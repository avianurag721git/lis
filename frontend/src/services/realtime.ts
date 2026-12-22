import { io, Socket } from "socket.io-client";
import { env } from "../utils/env";
import { tokenService } from "../modules/auth/token.service";
import { tenantService } from "../modules/tenant/tenant.service";
import { authService } from "../modules/auth/auth.service";

const PLATFORM_TENANT_ID = "platform";

const tokenClaims = (token: string | null): { role?: string; tenantId?: string } | null => {
  const part = token?.split(".")[1];
  if (!part) return null;
  try {
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(json) as { role?: string; tenantId?: string };
  } catch {
    return null;
  }
};

/**
 * Tenant to request in `join-tenant` / `join-trip-ops`. The server derives the room from the token;
 * only a platform SUPER_ADMIN may pick the lab tenant (mirrors the REST `x-tenant-id` switch).
 */
export const requestedRealtimeTenant = (): string | undefined => {
  const claims = tokenClaims(tokenService.getAccessToken());
  if (claims?.role !== "SUPER_ADMIN" || claims.tenantId !== PLATFORM_TENANT_ID) return undefined;
  return tenantService.getTenantId() ?? undefined;
};

/**
 * Socket.IO connection authenticated with the current access token (re-read on every reconnect).
 * `onConnect` runs on every (re)connect so room joins survive reconnects. When the handshake is
 * refused (expired/revoked token), the token is refreshed once via the HTTP client and the socket
 * reconnects.
 */
export const connectRealtime = (onConnect?: (socket: Socket) => void): Socket => {
  const socket = io(env.apiUrl, {
    transports: ["websocket", "polling"],
    auth: (cb: (data: Record<string, unknown>) => void) => cb({ token: tokenService.getAccessToken() ?? "" })
  });
  let refreshAttempted = false;
  socket.on("connect", () => {
    refreshAttempted = false;
    onConnect?.(socket);
  });
  socket.on("connect_error", (err: Error) => {
    if (socket.active || refreshAttempted || err.message !== "UNAUTHORIZED") return;
    refreshAttempted = true;
    const before = tokenService.getAccessToken();
    // Any authenticated call triggers the shared single-flight refresh in the HTTP interceptor.
    void authService
      .me()
      .catch(() => undefined)
      .then(() => {
        const after = tokenService.getAccessToken();
        if (after && after !== before && !socket.connected) socket.connect();
      });
  });
  return socket;
};

/** Unauthenticated connection for public pages (patient trip tracking: `join-trip` only). */
export const connectPublicRealtime = (onConnect?: (socket: Socket) => void): Socket => {
  const socket = io(env.apiUrl, { transports: ["websocket", "polling"], auth: {} });
  socket.on("connect", () => onConnect?.(socket));
  return socket;
};
