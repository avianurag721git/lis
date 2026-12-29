import { Server, Socket } from "socket.io";
import { logger } from "../common/logger/logger";
import { normalizeRole } from "../modules/auth/permissions";
import { logisticsService } from "../modules/logistics/logistics.service";
import { LocationUpdatePayload } from "../modules/logistics/logistics.types";
import { getSocketUser, resolveSocketTenant, SocketUser, userHasAnyPermission } from "./socketAuth";

let ioRef: Server | null = null;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const asUuid = (value: unknown): string | null =>
  typeof value === "string" && UUID_RE.test(value.trim()) ? value.trim() : null;

/** Lab managers may act on any trip of their tenant; everyone else only on trips assigned to them. */
const tripOwnerFilter = (user: SocketUser): string | undefined => {
  const role = normalizeRole(user.role);
  return role === "LAB_MANAGER" || role === "SUPER_ADMIN" ? undefined : user.userId;
};

const requireFieldUser = (socket: Socket, event: string): { user: SocketUser; tenantId: string } | null => {
  const user = getSocketUser(socket);
  const tenantId = user ? resolveSocketTenant(user) : null;
  if (!user || !tenantId || !userHasAnyPermission(user, ["SAMPLE_COLLECT"])) {
    socket.emit("realtime:error", { code: "FORBIDDEN", event });
    return null;
  }
  return { user, tenantId };
};

export const registerPhlebotomistTracking = (io: Server): void => {
  ioRef = io;

  io.on("connection", (socket: Socket) => {
    // Public patient tracking page (same data as GET /api/logistics/track/:bookingId).
    socket.on("join-trip", (bookingId: unknown) => {
      const id = asUuid(bookingId);
      if (id) {
        void socket.join(`trip:${id}`);
      }
    });

    socket.on("join-trip-ops", (requestedTenantId: unknown) => {
      const user = getSocketUser(socket);
      if (!user || !userHasAnyPermission(user, ["SAMPLE_COLLECT", "SAMPLE_RECEIVE", "ORDER_CREATE", "ANALYTICS_VIEW"])) {
        socket.emit("realtime:error", { code: "FORBIDDEN", event: "join-trip-ops" });
        return;
      }
      const tenantId = resolveSocketTenant(user, requestedTenantId);
      if (tenantId) {
        void socket.join(`trip-ops:${tenantId}`);
      }
    });

    socket.on(
      "phleb:location-update",
      async (payload: { tripId?: unknown; latitude?: unknown; longitude?: unknown } | undefined) => {
        const ctx = requireFieldUser(socket, "phleb:location-update");
        if (!ctx) return;
        const tripId = asUuid(payload?.tripId);
        const lat = typeof payload?.latitude === "number" ? payload.latitude : NaN;
        const lng = typeof payload?.longitude === "number" ? payload.longitude : NaN;
        if (!tripId || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
          return;
        }
        try {
          const { trip, etaMinutes, distanceKm } = await logisticsService.updateLocation(
            ctx.tenantId,
            tripId,
            lat,
            lng,
            tripOwnerFilter(ctx.user)
          );
          const update: LocationUpdatePayload = {
            tripId: trip.id,
            latitude: lat,
            longitude: lng,
            recordedAt: new Date().toISOString(),
            etaMinutes,
            distanceKm
          };
          emitTripLocation(trip.orderId, ctx.tenantId, update);
        } catch (err) {
          logger.warn({ err, tripId }, "phleb:location-update failed");
        }
      }
    );

    socket.on("phleb:trip-started", async (payload: { tripId?: unknown } | undefined) => {
      const ctx = requireFieldUser(socket, "phleb:trip-started");
      if (!ctx) return;
      const tripId = asUuid(payload?.tripId);
      if (!tripId) return;
      try {
        const trip = await logisticsService.getActiveTrip(ctx.tenantId, tripId, tripOwnerFilter(ctx.user));
        if (!trip) {
          socket.emit("realtime:error", { code: "TRIP_NOT_FOUND", event: "phleb:trip-started" });
          return;
        }
        const data = { orderId: trip.orderId, tripId: trip.id, at: new Date().toISOString() };
        io.to(`trip-ops:${ctx.tenantId}`).emit("trip:started", { success: true, data });
        io.to(`trip:${trip.orderId}`).emit("trip:started", { success: true, data });
      } catch (err) {
        logger.warn({ err, tripId }, "phleb:trip-started failed");
      }
    });

    socket.on("phleb:trip-completed", async (payload: { tripId?: unknown } | undefined) => {
      const ctx = requireFieldUser(socket, "phleb:trip-completed");
      if (!ctx) return;
      const tripId = asUuid(payload?.tripId);
      if (!tripId) return;
      try {
        const trip = await logisticsService.completeTrip(ctx.tenantId, tripId, tripOwnerFilter(ctx.user));
        const oid = trip.orderId;
        io.to(`trip:${oid}`).emit("trip:completed", { success: true, data: { orderId: oid } });
        io.to(`trip-ops:${ctx.tenantId}`).emit("trip:completed", { success: true, data: { orderId: oid } });
      } catch (err) {
        logger.warn({ err, tripId }, "phleb:trip-completed failed");
      }
    });
  });
};

export const emitTripLocation = (
  bookingId: string,
  tenantId: string,
  update: LocationUpdatePayload
): void => {
  if (!ioRef) return;
  ioRef.to(`trip:${bookingId}`).emit("trip:location", { success: true, data: update });
  ioRef.to(`trip-ops:${tenantId}`).emit("trip:location", {
    success: true,
    data: { ...update, bookingId }
  });
};
