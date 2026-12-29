import { Server as HttpServer } from "http";
import { Server } from "socket.io";
import { logger } from "../common/logger/logger";
import { env, isAllowedCorsOrigin } from "../config/env";
import { Sample } from "../modules/orders/orders.types";
import { db } from "../database/postgres";
import { registerPhlebotomistTracking } from "./phlebotomistTracking";
import { getSocketUser, isStaffUser, resolveSocketTenant, socketAuthMiddleware } from "./socketAuth";

let io: Server | null = null;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const initRealtime = (httpServer: HttpServer): Server => {
  io = new Server(httpServer, {
    cors: {
      origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
        callback(null, isAllowedCorsOrigin(origin));
      },
      methods: ["GET", "POST"]
    }
  });

  io.use(socketAuthMiddleware);

  io.on("connection", (socket) => {
    // Client-supplied tenant ids are ignored; the room tenant comes from the verified token.
    socket.on("join-tenant", (requestedTenantId: unknown) => {
      const user = getSocketUser(socket);
      if (!user || !isStaffUser(user)) {
        socket.emit("realtime:error", { code: "FORBIDDEN", event: "join-tenant" });
        return;
      }
      const tenantId = resolveSocketTenant(user, requestedTenantId);
      if (tenantId) {
        void socket.join(`tenant:${tenantId}`);
      }
    });
    socket.on("join-order", (orderId: unknown) => {
      void (async () => {
        const user = getSocketUser(socket);
        if (!user || !isStaffUser(user) || typeof orderId !== "string" || !UUID_RE.test(orderId.trim())) {
          socket.emit("realtime:error", { code: "FORBIDDEN", event: "join-order" });
          return;
        }
        const tenantId = resolveSocketTenant(user);
        if (!tenantId || !env.databaseUrl) return;
        try {
          const owned = await db.query(`SELECT 1 FROM order_bookings WHERE tenant_id = $1 AND id = $2 LIMIT 1`, [
            tenantId,
            orderId.trim()
          ]);
          if (owned.rows[0]) {
            void socket.join(`order:${orderId.trim()}`);
          } else {
            socket.emit("realtime:error", { code: "FORBIDDEN", event: "join-order" });
          }
        } catch (err) {
          logger.warn({ err }, "join-order lookup failed");
        }
      })();
    });
  });

  registerPhlebotomistTracking(io);

  logger.info("Socket.io realtime ready");
  return io;
};

export const emitDashboardStatsUpdate = (
  tenantId: string,
  reason: string,
  extra?: Record<string, unknown>
): void => {
  if (!io) return;
  io.to(`tenant:${tenantId}`).emit("dashboard:stats-update", {
    success: true,
    data: {
      reason,
      at: new Date().toISOString(),
      ...(extra ?? {})
    }
  });
};

export const emitSampleUpdated = (tenantId: string, sample: Sample): void => {
  if (!io) return;
  io.to(`tenant:${tenantId}`).emit("sample:updated", { success: true, data: { sample } });
  io.to(`order:${sample.orderId}`).emit("order:pipeline-update", {
    success: true,
    data: { orderId: sample.orderId, sampleId: sample.id, status: sample.status }
  });
  emitDashboardStatsUpdate(tenantId, "sample-updated", { sampleId: sample.id, status: sample.status });
};

export const emitLabResultQueueUpdate = (
  tenantId: string,
  payload: { orderId: string; activatedBy: string; count: number }
): void => {
  if (!io) return;
  io.to(`tenant:${tenantId}`).emit("lab-result:queue-update", { success: true, data: payload });
  io.to(`order:${payload.orderId}`).emit("order:pipeline-update", {
    success: true,
    data: { orderId: payload.orderId, reason: "processing-activated", count: payload.count }
  });
  emitDashboardStatsUpdate(tenantId, "lab-queue-update", payload);
};

export const emitOrderPipelineUpdate = (
  tenantId: string,
  orderId: string,
  pipeline: unknown
): void => {
  if (!io) return;
  io.to(`tenant:${tenantId}`).emit("order:pipeline-update", { success: true, data: { orderId, pipeline } });
  io.to(`order:${orderId}`).emit("order:pipeline-update", { success: true, data: { orderId, pipeline } });
};

export const emitLabResultApproved = (tenantId: string, result: unknown): void => {
  if (!io) return;
  io.to(`tenant:${tenantId}`).emit("lab-result:technician-approved", { success: true, data: { result } });
  emitDashboardStatsUpdate(tenantId, "technician-approved");
};

export const emitLabResultPathologistVerified = (tenantId: string, verified: unknown[]): void => {
  if (!io) return;
  io.to(`tenant:${tenantId}`).emit("lab-result:pathologist-verified", { success: true, data: { verified } });
  emitDashboardStatsUpdate(tenantId, "pathologist-verified", { count: verified.length });
};

export const emitOrderBooked = (tenantId: string, orderId: string): void => {
  emitDashboardStatsUpdate(tenantId, "order-booked", { orderId });
};

export const emitKioskTokenCreated = (
  tenantId: string,
  payload: {
    tokenId: string;
    tokenLabel: string;
    orderNumber: string;
    patientName: string;
    amountMinor: number;
  }
): void => {
  if (!io) return;
  io.to(`tenant:${tenantId}`).emit("kiosk:token-created", {
    success: true,
    data: { ...payload, at: new Date().toISOString() }
  });
  emitDashboardStatsUpdate(tenantId, "kiosk-token-created", payload);
};

/** Live feed when an analyzer (HL7/ASTM) pushes results into a DRAFT lab result. */
export const emitAnalyzerDataReceived = (tenantId: string, payload: Record<string, unknown>): void => {
  if (!io) return;
  io.to(`tenant:${tenantId}`).emit("analyzer:data-received", {
    success: true,
    data: {
      at: new Date().toISOString(),
      ...payload
    }
  });
  emitDashboardStatsUpdate(tenantId, "analyzer-data", {
    barcode: payload.barcode,
    labResultIds: payload.labResultIds
  });
};
