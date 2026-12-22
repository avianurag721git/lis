import type { User, Permission, UserRole } from "./auth.types";
import { env } from "../../config/env";
import { db } from "../../database/postgres";

/**
 * Durable user store. Postgres (`auth_users`) is the single source of truth.
 * There is deliberately no JSON file copy: password hashes never touch disk.
 */

const rowToUser = (row: Record<string, unknown>): User => {
  const raw = row.custom_permissions;
  const perms = Array.isArray(raw)
    ? (raw as Permission[])
    : typeof raw === "string"
      ? (JSON.parse(raw) as Permission[])
      : null;
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    name: String(row.name),
    email: String(row.email),
    passwordHash: String(row.password_hash),
    role: row.role as UserRole,
    // `null` means "never customised": fall back to role defaults (handled in permissions.ts).
    customPermissions: perms ?? [],
    refreshTokenHash: null,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at ?? new Date().toISOString())
  };
};

const SELECT_COLUMNS = `id, tenant_id, name, email, password_hash, role, custom_permissions, created_at`;

/** Throws on database errors: callers must never treat an outage as "no users". */
export const loadAuthUsersFromDatabase = async (tenantId?: string): Promise<User[]> => {
  if (!env.databaseUrl) return [];
  const result = tenantId
    ? await db.query(`SELECT ${SELECT_COLUMNS} FROM auth_users WHERE tenant_id = $1 ORDER BY created_at`, [tenantId])
    : await db.query(`SELECT ${SELECT_COLUMNS} FROM auth_users ORDER BY created_at`);
  return result.rows.map((row) => rowToUser(row as Record<string, unknown>));
};

export const findAuthUserByIdInDatabase = async (id: string): Promise<User | null> => {
  if (!env.databaseUrl) return null;
  const result = await db.query(`SELECT ${SELECT_COLUMNS} FROM auth_users WHERE id = $1`, [id]);
  const row = result.rows[0];
  return row ? rowToUser(row as Record<string, unknown>) : null;
};

export const findAuthUserByEmailInDatabase = async (tenantId: string, email: string): Promise<User | null> => {
  if (!env.databaseUrl) return null;
  const result = await db.query(
    `SELECT ${SELECT_COLUMNS} FROM auth_users WHERE tenant_id = $1 AND email = $2`,
    [tenantId, email.toLowerCase()]
  );
  const row = result.rows[0];
  return row ? rowToUser(row as Record<string, unknown>) : null;
};

/** Insert or update a user. `passwordHash` is only written when `updatePassword` is true. */
export const upsertAuthUserInDatabase = async (
  user: User,
  opts: { updatePassword?: boolean } = {}
): Promise<void> => {
  if (!env.databaseUrl) return;
  const passwordClause = opts.updatePassword ? "password_hash = EXCLUDED.password_hash," : "";
  await db.query(
    `INSERT INTO auth_users (
       id, tenant_id, name, email, password_hash, role, custom_permissions, created_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::timestamptz,NOW())
     ON CONFLICT (id) DO UPDATE SET
       tenant_id = EXCLUDED.tenant_id,
       name = EXCLUDED.name,
       email = EXCLUDED.email,
       ${passwordClause}
       role = EXCLUDED.role,
       custom_permissions = EXCLUDED.custom_permissions,
       updated_at = NOW()`,
    [
      user.id,
      user.tenantId,
      user.name,
      user.email.toLowerCase(),
      user.passwordHash,
      user.role,
      JSON.stringify(user.customPermissions ?? []),
      user.createdAt
    ]
  );
};

/** Creates the user only if absent (no-op when the (tenant, email) pair already exists). */
export const insertAuthUserIfAbsent = async (user: User): Promise<boolean> => {
  if (!env.databaseUrl) return false;
  const result = await db.query(
    `INSERT INTO auth_users (id, tenant_id, name, email, password_hash, role, custom_permissions, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::timestamptz,NOW())
     ON CONFLICT (tenant_id, email) DO NOTHING`,
    [
      user.id,
      user.tenantId,
      user.name,
      user.email.toLowerCase(),
      user.passwordHash,
      user.role,
      JSON.stringify(user.customPermissions ?? []),
      user.createdAt
    ]
  );
  return (result.rowCount ?? 0) > 0;
};

export const updateAuthUserPasswordInDatabase = async (id: string, passwordHash: string): Promise<void> => {
  if (!env.databaseUrl) return;
  await db.query(`UPDATE auth_users SET password_hash = $2, updated_at = NOW() WHERE id = $1`, [id, passwordHash]);
};
