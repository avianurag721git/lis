import { Socket } from "socket.io";
import { logger } from "../common/logger/logger";
import { PLATFORM_TENANT_ID } from "../common/middleware/rbac.middleware";
import { assertAccessTokenNotRevoked, getUserById } from "../modules/auth/auth.service";
import { hasAnyPermission, normalizeRole, Permission, resolveEffectivePermissions } from "../modules/auth/permissions";

export type SocketUser = {
  userId: string;
  email: string;
  role: string;
  tenantId: string;
  permissions: Permission[];
};

/** Roles that only ever see their own records and must never join tenant-wide rooms. */
const NON_STAFF_ROLES = new Set(["PATIENT", "B2B_FRANCHISEE"]);

const extractToken = (socket: Socket): string | null => {
  const auth = socket.handshake.auth as { token?: unknown } | undefined;
  const raw = typeof auth?.token === "string" ? auth.token : null;
  if (raw) return raw.startsWith("Bearer ") ? raw.slice("Bearer ".length) : raw;
  const header = socket.handshake.headers.authorization;
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    return header.slice("Bearer ".length);
  }
  return null;
};

/**
 * Socket.IO handshake middleware. A presented token must be a valid, non-revoked access token;
 * otherwise the connection is refused. Connections without a token are admitted as anonymous and
 * may only use public events (`join-trip`); every tenant-scoped room requires `socket.data.user`.
 */
export const socketAuthMiddleware = (socket: Socket, next: (err?: Error) => void): void => {
  void (async () => {
    const token = extractToken(socket);
    if (!token) {
      socket.data.user = null;
      next();
      return;
    }
    try {
      const decoded = await assertAccessTokenNotRevoked(token);
      const stored = getUserById(decoded.sub);
      const role = stored?.role ?? decoded.role;
      const user: SocketUser = {
        userId: decoded.sub,
        email: decoded.email,
        role,
        tenantId: decoded.tenantId,
        permissions: stored ? resolveEffectivePermissions(stored) : decoded.permissions ?? []
      };
      socket.data.user = user;
      next();
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : err }, "Socket auth rejected");
      next(new Error("UNAUTHORIZED"));
    }
  })();
};

export const getSocketUser = (socket: Socket): SocketUser | null => (socket.data.user as SocketUser | null) ?? null;

export const isStaffUser = (user: SocketUser): boolean => !NON_STAFF_ROLES.has(normalizeRole(user.role));

export const userHasAnyPermission = (user: SocketUser, perms: Permission[]): boolean =>
  hasAnyPermission({ role: user.role, customPermissions: user.permissions }, perms);

/**
 * Tenant a socket may join: always the token's tenant. A platform SUPER_ADMIN (token tenant
 * `platform`) may join the lab tenant it explicitly requests, mirroring the REST `x-tenant-id` switch.
 */
export const resolveSocketTenant = (user: SocketUser, requested?: unknown): string | null => {
  if (normalizeRole(user.role) === "SUPER_ADMIN" && user.tenantId === PLATFORM_TENANT_ID) {
    return typeof requested === "string" && requested.trim() ? requested.trim() : null;
  }
  return user.tenantId || null;
};
