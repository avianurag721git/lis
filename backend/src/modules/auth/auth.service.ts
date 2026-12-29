import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID } from "crypto";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { logger } from "../../common/logger/logger";
import { env } from "../../config/env";
import { tokenBlacklist } from "../../common/security/tokenBlacklist";
import { runQaDatabaseSeed } from "../../database/qaSeed";
import { db } from "../../database/postgres";
import type { JwtPayload, PublicUser, RegisterRole, User, UserRole } from "./auth.types";
import {
  normalizeRole,
  Permission,
  resolveEffectivePermissions,
  ROLE_DEFAULT_PERMISSIONS
} from "./permissions";
import {
  findAuthUserByEmailInDatabase,
  findAuthUserByIdInDatabase,
  insertAuthUserIfAbsent,
  loadAuthUsersFromDatabase,
  revokeAllRefreshSessionsInDatabase,
  setAuthUserActiveInDatabase,
  updateAuthUserPasswordInDatabase,
  upsertAuthUserInDatabase
} from "./auth.userStore";

export const TOKEN_ISSUER = "lis-api";
export const TOKEN_AUDIENCE = "lis-web";
const USER_CACHE_TTL_MS = 60_000;

type RegisterInput = {
  tenantId: string;
  name: string;
  email: string;
  password: string;
  role: RegisterRole;
};

type LoginInput = {
  tenantId: string;
  email: string;
  password: string;
};

type AuthTokens = {
  accessToken: string;
  refreshToken: string;
  accessExpiresIn: string;
};

type AuthResult = AuthTokens & {
  user: PublicUser;
};

type AccessClaims = JwtPayload & { jti: string; exp?: number };
type RefreshClaims = { sub: string; tenantId: string; jti: string; typ: "refresh"; exp?: number };

/* ------------------------------------------------------------------ */
/* User cache: Postgres is authoritative; the cache only avoids a DB  */
/* round-trip per request and is refreshed after TTL.                 */
/* ------------------------------------------------------------------ */

type CachedUser = { user: User; loadedAt: number };
const userCache = new Map<string, CachedUser>();

const cacheUser = (user: User): User => {
  userCache.set(user.id, { user, loadedAt: Date.now() });
  return user;
};

/** Synchronous read of the cached user. Only valid after `authenticate` has resolved the user. */
export const getUserById = (id: string): User | undefined => userCache.get(id)?.user;

/** Authoritative lookup: fresh cache hit, else Postgres. */
export const resolveUserById = async (id: string): Promise<User | null> => {
  const hit = userCache.get(id);
  if (hit && (!env.databaseUrl || Date.now() - hit.loadedAt < USER_CACHE_TTL_MS)) {
    return hit.user;
  }
  if (!env.databaseUrl) return null;
  const user = await findAuthUserByIdInDatabase(id);
  if (!user) {
    userCache.delete(id);
    return null;
  }
  return cacheUser(user);
};

/** Strict tenant + email lookup. No cross-tenant fallback. */
const findUserByEmail = async (tenantId: string, email: string): Promise<User | null> => {
  const normalized = email.trim().toLowerCase();
  if (env.databaseUrl) {
    const user = await findAuthUserByEmailInDatabase(tenantId, normalized);
    return user ? cacheUser(user) : null;
  }
  for (const { user } of userCache.values()) {
    if (user.tenantId === tenantId && user.email.toLowerCase() === normalized) return user;
  }
  return null;
};

/** Insert a new user. Returns false when (tenant, email) is already taken. */
const insertUser = async (user: User): Promise<boolean> => {
  if (env.databaseUrl) {
    const inserted = await insertAuthUserIfAbsent(user);
    if (inserted) cacheUser(user);
    return inserted;
  }
  if (await findUserByEmail(user.tenantId, user.email)) return false;
  cacheUser(user);
  return true;
};

/* ------------------------------------------------------------------ */
/* Refresh sessions: one row per issued refresh token (jti).          */
/* ------------------------------------------------------------------ */

const memorySessions = new Map<string, { userId: string; tenantId: string; expMs: number; revoked: boolean }>();

const createSession = async (jti: string, userId: string, tenantId: string, expUnixSec: number): Promise<void> => {
  if (!env.databaseUrl) {
    memorySessions.set(jti, { userId, tenantId, expMs: expUnixSec * 1000, revoked: false });
    return;
  }
  await db.query(
    `INSERT INTO auth_refresh_sessions (jti, user_id, tenant_id, expires_at)
     VALUES ($1, $2, $3, to_timestamp($4))`,
    [jti, userId, tenantId, expUnixSec]
  );
};

/**
 * Atomically marks a session as used. Returns the owning user id on success.
 * Returns "REUSED" when the token was already consumed (possible theft), in which
 * case every session for that user is revoked. Returns null when unknown or expired.
 */
const consumeSession = async (jti: string): Promise<{ userId: string } | "REUSED" | null> => {
  if (!env.databaseUrl) {
    const s = memorySessions.get(jti);
    if (!s || s.expMs <= Date.now()) return null;
    if (s.revoked) {
      for (const [k, v] of memorySessions) if (v.userId === s.userId) v.revoked = true;
      return "REUSED";
    }
    s.revoked = true;
    return { userId: s.userId };
  }
  const consumed = await db.query(
    `UPDATE auth_refresh_sessions SET revoked_at = NOW()
     WHERE jti = $1 AND revoked_at IS NULL AND expires_at > NOW()
     RETURNING user_id`,
    [jti]
  );
  if (consumed.rows[0]) return { userId: String(consumed.rows[0].user_id) };

  const existing = await db.query(`SELECT user_id, revoked_at FROM auth_refresh_sessions WHERE jti = $1`, [jti]);
  const row = existing.rows[0];
  if (row?.revoked_at) {
    await db.query(
      `UPDATE auth_refresh_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
      [row.user_id]
    );
    logger.warn({ userId: row.user_id }, "Refresh token reuse detected; all sessions revoked");
    return "REUSED";
  }
  return null;
};

const revokeSession = async (jti: string, userId: string): Promise<void> => {
  if (!env.databaseUrl) {
    const s = memorySessions.get(jti);
    if (s && s.userId === userId) s.revoked = true;
    return;
  }
  await db.query(
    `UPDATE auth_refresh_sessions SET revoked_at = NOW() WHERE jti = $1 AND user_id = $2 AND revoked_at IS NULL`,
    [jti, userId]
  );
};

/* ------------------------------------------------------------------ */
/* Tokens                                                             */
/* ------------------------------------------------------------------ */

const toPublicUser = (user: User): PublicUser => {
  const effectivePermissions = resolveEffectivePermissions(user);
  return {
    id: user.id,
    tenantId: user.tenantId,
    name: user.name,
    email: user.email,
    role: user.role,
    customPermissions: user.customPermissions,
    effectivePermissions,
    createdAt: user.createdAt,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword
  };
};

const defaultPermissionsForRole = (role: RegisterRole | UserRole): Permission[] => {
  const labRole = normalizeRole(role);
  return [...ROLE_DEFAULT_PERMISSIONS[labRole]];
};

const buildAccessPayload = (user: User): JwtPayload => ({
  sub: user.id,
  email: user.email,
  role: user.role,
  tenantId: user.tenantId,
  permissions: resolveEffectivePermissions(user)
});

/** Issues an access token and a session-bound refresh token for one device. */
const issueSession = async (user: User): Promise<AuthTokens> => {
  const accessJti = randomUUID();
  const refreshJti = randomUUID();
  const accessOptions: jwt.SignOptions = {
    expiresIn: env.jwtAccessExpiresIn as any,
    issuer: TOKEN_ISSUER,
    audience: TOKEN_AUDIENCE
  };
  const refreshOptions: jwt.SignOptions = {
    expiresIn: env.jwtRefreshExpiresIn as any,
    issuer: TOKEN_ISSUER,
    audience: TOKEN_AUDIENCE
  };
  const accessToken = jwt.sign({ ...buildAccessPayload(user), jti: accessJti }, env.jwtAccessSecret, accessOptions);
  const refreshToken = jwt.sign(
    { sub: user.id, tenantId: user.tenantId, jti: refreshJti, typ: "refresh" },
    env.jwtRefreshSecret,
    refreshOptions
  );
  const exp = (jwt.decode(refreshToken) as RefreshClaims | null)?.exp;
  if (!exp) {
    throw new AppError("Failed to issue session", HTTP_STATUS.INTERNAL_SERVER_ERROR, "SESSION_ISSUE_FAILED");
  }
  await createSession(refreshJti, user.id, user.tenantId, exp);
  return { accessToken, refreshToken, accessExpiresIn: env.jwtAccessExpiresIn };
};

/* Dummy hash so a missing user costs the same bcrypt time as a wrong password. */
const DUMMY_HASH = bcrypt.hashSync("timing-equalisation-only", 12);

/* ------------------------------------------------------------------ */
/* Startup                                                            */
/* ------------------------------------------------------------------ */

/** Warms the cache from Postgres. Called after the schema exists. */
export const initAuthUserCache = async (): Promise<void> => {
  if (!env.databaseUrl) {
    logger.warn("DATABASE_URL not set: auth users are kept in memory only (dev mode)");
    return;
  }
  const users = await loadAuthUsersFromDatabase();
  for (const user of users) cacheUser(user);
  logger.info({ count: users.length }, "Auth user cache loaded from Postgres");
};

/* ------------------------------------------------------------------ */
/* Public API                                                         */
/* ------------------------------------------------------------------ */

export const getUserIdByEmail = async (tenantId: string, email: string): Promise<string | undefined> =>
  (await findUserByEmail(tenantId, email))?.id;

/** Creates an account without issuing a session (used by platform provisioning). */
export const createUserAccount = async (
  input: RegisterInput & { mustChangePassword?: boolean }
): Promise<PublicUser> => {
  const normalizedEmail = input.email.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(input.password, 12);
  const user: User = {
    id: randomUUID(),
    tenantId: input.tenantId,
    name: input.name.trim(),
    email: normalizedEmail,
    passwordHash,
    role: input.role,
    customPermissions: defaultPermissionsForRole(input.role),
    refreshTokenHash: null,
    createdAt: new Date().toISOString(),
    isActive: true,
    mustChangePassword: input.mustChangePassword === true
  };
  const inserted = await insertUser(user);
  if (!inserted) {
    throw new AppError("Email already in use", HTTP_STATUS.CONFLICT, "EMAIL_EXISTS");
  }
  return toPublicUser(user);
};

/** Self-service/staff registration: creates the account and starts a session for it. */
export const registerUser = async (input: RegisterInput): Promise<AuthResult> => {
  const created = await createUserAccount(input);
  const user = await resolveUserById(created.id);
  if (!user) {
    throw new AppError("Registration failed", HTTP_STATUS.INTERNAL_SERVER_ERROR, "REGISTRATION_FAILED");
  }
  const tokens = await issueSession(user);
  return { user: toPublicUser(user), ...tokens };
};

export const loginUser = async (input: LoginInput): Promise<AuthResult> => {
  // Strict: the email must exist inside the selected tenant. No cross-tenant guessing.
  const user = await findUserByEmail(input.tenantId, input.email);
  const passwordMatches = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !passwordMatches) {
    throw new AppError("Invalid credentials", HTTP_STATUS.UNAUTHORIZED, "INVALID_CREDENTIALS");
  }
  if (!user.isActive) {
    throw new AppError(
      "This account has been deactivated. Contact your laboratory administrator.",
      HTTP_STATUS.FORBIDDEN,
      "ACCOUNT_DISABLED"
    );
  }
  const tokens = await issueSession(user);
  return { user: toPublicUser(user), ...tokens };
};

export const refreshAccessToken = async (refreshToken: string): Promise<AuthTokens> => {
  let decoded: RefreshClaims;
  try {
    decoded = jwt.verify(refreshToken, env.jwtRefreshSecret, {
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE
    }) as RefreshClaims;
  } catch {
    throw new AppError("Invalid refresh token", HTTP_STATUS.UNAUTHORIZED, "INVALID_REFRESH_TOKEN");
  }
  if (decoded.typ !== "refresh" || !decoded.jti || !decoded.sub) {
    throw new AppError("Invalid refresh token", HTTP_STATUS.UNAUTHORIZED, "INVALID_REFRESH_TOKEN");
  }

  const consumed = await consumeSession(decoded.jti);
  if (consumed === "REUSED") {
    throw new AppError("Refresh token revoked", HTTP_STATUS.UNAUTHORIZED, "REFRESH_TOKEN_REVOKED");
  }
  if (!consumed || consumed.userId !== decoded.sub) {
    throw new AppError("Refresh token revoked", HTTP_STATUS.UNAUTHORIZED, "REFRESH_TOKEN_REVOKED");
  }

  const user = await resolveUserById(decoded.sub);
  if (!user || user.tenantId !== decoded.tenantId) {
    throw new AppError("Refresh token not recognized", HTTP_STATUS.UNAUTHORIZED, "REFRESH_TOKEN_REVOKED");
  }
  if (!user.isActive) {
    throw new AppError("Account deactivated", HTTP_STATUS.UNAUTHORIZED, "ACCOUNT_DISABLED");
  }
  return issueSession(user);
};

/** Self-service password change; clears the forced-change flag, ends every session and starts a new one. */
export const changeOwnPassword = async (
  userId: string,
  currentPassword: string,
  newPassword: string
): Promise<AuthResult> => {
  const user = await resolveUserById(userId);
  if (!user) {
    throw new AppError("User not found", HTTP_STATUS.NOT_FOUND, "USER_NOT_FOUND");
  }
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw new AppError("Current password is incorrect", HTTP_STATUS.BAD_REQUEST, "INVALID_CURRENT_PASSWORD");
  }
  if (await bcrypt.compare(newPassword, user.passwordHash)) {
    throw new AppError("Choose a password different from the current one", HTTP_STATUS.BAD_REQUEST, "PASSWORD_REUSED");
  }
  const passwordHash = await bcrypt.hash(newPassword, 12);
  await updateAuthUserPasswordInDatabase(user.id, passwordHash, false);
  await revokeAllRefreshSessionsInDatabase(user.id);
  user.passwordHash = passwordHash;
  user.mustChangePassword = false;
  cacheUser(user);
  const tokens = await issueSession(user);
  return { user: toPublicUser(user), ...tokens };
};

/** Admin-initiated reset: stores a hash of the temporary password and forces a change at next sign-in. */
export const resetUserPasswordToTemporary = async (userId: string, temporaryPassword: string): Promise<void> => {
  const user = await resolveUserById(userId);
  if (!user) {
    throw new AppError("User not found", HTTP_STATUS.NOT_FOUND, "USER_NOT_FOUND");
  }
  const passwordHash = await bcrypt.hash(temporaryPassword, 12);
  await updateAuthUserPasswordInDatabase(user.id, passwordHash, true);
  await revokeAllRefreshSessionsInDatabase(user.id);
  user.passwordHash = passwordHash;
  user.mustChangePassword = true;
  cacheUser(user);
};

export const setUserActive = async (userId: string, tenantId: string, active: boolean, actorUserId: string): Promise<PublicUser> => {
  const user = await resolveUserById(userId);
  if (!user || user.tenantId !== tenantId) {
    throw new AppError("User not found", HTTP_STATUS.NOT_FOUND, "USER_NOT_FOUND");
  }
  await setAuthUserActiveInDatabase(userId, tenantId, active, actorUserId);
  user.isActive = active;
  cacheUser(user);
  return toPublicUser(user);
};

/** Updates name and/or role. A role change resets permissions to that role's defaults. */
export const updateUserProfile = async (
  userId: string,
  tenantId: string,
  input: { name?: string; role?: RegisterRole }
): Promise<{ user: PublicUser; roleChanged: boolean }> => {
  const user = await resolveUserById(userId);
  if (!user || user.tenantId !== tenantId) {
    throw new AppError("User not found", HTTP_STATUS.NOT_FOUND, "USER_NOT_FOUND");
  }
  const roleChanged = input.role !== undefined && normalizeRole(input.role) !== normalizeRole(user.role);
  if (input.name?.trim()) user.name = input.name.trim();
  if (roleChanged && input.role) {
    user.role = input.role;
    user.customPermissions = defaultPermissionsForRole(input.role);
  }
  await upsertAuthUserInDatabase(user);
  cacheUser(user);
  return { user: toPublicUser(user), roleChanged };
};

export const logoutUser = async (
  userId: string,
  opts?: { accessToken?: string | null; refreshToken?: string | null }
): Promise<void> => {
  if (opts?.refreshToken) {
    const decoded = jwt.decode(opts.refreshToken) as RefreshClaims | null;
    if (decoded?.jti) {
      await revokeSession(decoded.jti, userId);
    }
  }

  if (opts?.accessToken) {
    const decoded = jwt.decode(opts.accessToken) as AccessClaims | null;
    if (decoded?.jti && decoded.exp) {
      await tokenBlacklist.revoke(decoded.jti, decoded.exp);
    }
  }
};

export const assertAccessTokenNotRevoked = async (token: string): Promise<JwtPayload> => {
  const decoded = jwt.verify(token, env.jwtAccessSecret, {
    issuer: TOKEN_ISSUER,
    audience: TOKEN_AUDIENCE
  }) as AccessClaims;
  if (decoded.jti && (await tokenBlacklist.isRevoked(decoded.jti))) {
    throw new AppError("Token revoked", HTTP_STATUS.UNAUTHORIZED, "TOKEN_REVOKED");
  }
  return decoded;
};

/**
 * Creates a platform SUPER_ADMIN for the SaaS portal when demo seeding is enabled.
 * Only creates the account if it does not exist; never resets an existing password.
 */
export const seedSuperAdminIfEnabled = async (): Promise<void> => {
  if (!env.authSeedDemoUser) return;
  await upsertSuperAdminUser({
    email: "superadmin@platform.local",
    password: env.authSeedPassword,
    name: "Platform Super Admin",
    tenantId: "platform"
  });
  logger.info({ tenantId: "platform" }, "SUPER_ADMIN seed ready for SaaS portal");
};

/**
 * Idempotent seed user. Creates the account when missing; for existing accounts it
 * refreshes name, role and default permissions but NEVER overwrites the password.
 */
export const upsertSeedUser = async (
  input: Omit<RegisterInput, "role"> & { role: RegisterRole | "SUPER_ADMIN" }
): Promise<PublicUser> => {
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = await findUserByEmail(input.tenantId, normalizedEmail);
  if (existing) {
    existing.name = input.name.trim();
    existing.role = input.role;
    existing.customPermissions = existing.customPermissions?.length
      ? existing.customPermissions
      : defaultPermissionsForRole(input.role);
    await upsertAuthUserInDatabase(existing);
    cacheUser(existing);
    return toPublicUser(existing);
  }
  const passwordHash = await bcrypt.hash(input.password, 12);
  const user: User = {
    id: randomUUID(),
    tenantId: input.tenantId,
    name: input.name.trim(),
    email: normalizedEmail,
    passwordHash,
    role: input.role,
    customPermissions: defaultPermissionsForRole(input.role),
    refreshTokenHash: null,
    createdAt: new Date().toISOString(),
    isActive: true,
    mustChangePassword: false
  };
  await insertUser(user);
  return toPublicUser(user);
};

export const upsertDemoUser = async (input: RegisterInput): Promise<PublicUser> => upsertSeedUser(input);

export const listTenantUsers = async (tenantId: string): Promise<PublicUser[]> => {
  if (env.databaseUrl) {
    const users = await loadAuthUsersFromDatabase(tenantId);
    return users.map((u) => toPublicUser(cacheUser(u)));
  }
  return [...userCache.values()].map((c) => c.user).filter((u) => u.tenantId === tenantId).map(toPublicUser);
};

export const updateUserPermissions = async (userId: string, permissions: Permission[]): Promise<PublicUser> => {
  const user = await resolveUserById(userId);
  if (!user) {
    throw new AppError("User not found", HTTP_STATUS.NOT_FOUND, "USER_NOT_FOUND");
  }
  user.customPermissions = [...permissions];
  await upsertAuthUserInDatabase(user);
  cacheUser(user);
  return toPublicUser(user);
};

export const loadTenantPermissionOverrides = async (tenantId: string): Promise<void> => {
  const { userPermissionsRepository } = await import("../users/userPermissions.repository.js");
  const map = await userPermissionsRepository.loadAllForTenant(tenantId);
  for (const [userId, permissions] of map.entries()) {
    const user = await resolveUserById(userId);
    if (!user || user.tenantId !== tenantId) continue;
    user.customPermissions = permissions;
    await upsertAuthUserInDatabase(user);
    cacheUser(user);
  }
};

/** Applies stored permission overrides for every tenant that has users. */
export const loadAllTenantPermissionOverrides = async (): Promise<void> => {
  if (!env.databaseUrl) return;
  const res = await db.query(`SELECT DISTINCT tenant_id FROM auth_users`);
  await Promise.all(res.rows.map((row) => loadTenantPermissionOverrides(String(row.tenant_id))));
};

/** Idempotent platform super-admin account. Same no-overwrite rule as `upsertSeedUser`. */
export const upsertSuperAdminUser = async (input: {
  email: string;
  password: string;
  name: string;
  tenantId?: string;
}): Promise<PublicUser> =>
  upsertSeedUser({
    tenantId: input.tenantId ?? "platform",
    email: input.email,
    password: input.password,
    name: input.name,
    role: "SUPER_ADMIN"
  });

export type QaDemoUserKey = "admin" | "receptionist" | "labtech" | "pathologist" | "phlebotomist" | "b2b";

export const QA_DEMO_USERS: Array<{
  key: QaDemoUserKey;
  name: string;
  email: string;
  role: RegisterRole;
}> = [
  { key: "admin", name: "Demo Admin", email: "admin@demo.local", role: "LAB_MANAGER" },
  { key: "receptionist", name: "Demo Receptionist", email: "receptionist@demo.local", role: "RECEPTIONIST" },
  { key: "labtech", name: "QA Lab Technician", email: "labtech@demo.local", role: "LAB_TECH" },
  { key: "pathologist", name: "Dr. QA Pathologist", email: "pathologist@demo.local", role: "PATHOLOGIST" },
  { key: "phlebotomist", name: "QA Phlebotomist", email: "phlebo@demo.local", role: "PHLEBOTOMIST" },
  { key: "b2b", name: "QA B2B Franchisee", email: "b2b@demo.local", role: "B2B_FRANCHISEE" }
];

export const seedQaDemoUsers = async (tenantId: string, password: string): Promise<Record<QaDemoUserKey, string>> => {
  const ids = {} as Record<QaDemoUserKey, string>;
  await Promise.all(
    QA_DEMO_USERS.map(async (spec) => {
      const user = await upsertDemoUser({
        tenantId,
        name: spec.name,
        email: spec.email,
        password,
        role: spec.role
      });
      ids[spec.key] = user.id;
    })
  );
  return ids;
};

/** Demo tenant users + QA catalog. Opt-in only (`AUTH_SEED_DEMO_USER=true`). */
export const seedDemoAuthUserIfEnabled = async (): Promise<void> => {
  if (!env.authSeedDemoUser) {
    return;
  }
  const ids = await seedQaDemoUsers(env.authSeedTenantId, env.authSeedPassword);
  await runQaDatabaseSeed(env.authSeedTenantId, ids.pathologist);
  logger.info(
    { tenantId: env.authSeedTenantId, users: Object.keys(ids) },
    "AUTH_SEED_DEMO_USER: QA demo accounts and B2B seed ready"
  );
};