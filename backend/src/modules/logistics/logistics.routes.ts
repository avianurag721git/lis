import { Router } from "express";
import { authenticate } from "../../common/middleware/auth.middleware";
import { requirePermission } from "../../common/middleware/permission.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { publicTrackRateLimiter } from "../../common/middleware/rateLimit.middleware";
import {
  bookingIdParamSchema,
  completeTrip,
  getPublicTrack,
  getTripByOrder,
  listActiveTrips,
  orderIdParamSchema,
  startTrip,
  startTripSchema,
  tripIdParamSchema
} from "./logistics.controller";

const logisticsRouter = Router();
const logisticsPublicRouter = Router();

logisticsRouter.post("/trips/start", authenticate, requireTenant, requirePermission("SAMPLE_COLLECT"), startTripSchema, startTrip);
logisticsRouter.post(
  "/trips/:tripId/complete",
  authenticate,
  requireTenant,
  requirePermission("SAMPLE_COLLECT"),
  tripIdParamSchema,
  completeTrip
);
logisticsRouter.get(
  "/trips/active",
  authenticate,
  requireTenant,
  requirePermission("SAMPLE_COLLECT", "SAMPLE_RECEIVE", "ORDER_CREATE", "ANALYTICS_VIEW"),
  listActiveTrips
);
logisticsRouter.get(
  "/trips/by-order/:orderId",
  authenticate,
  requireTenant,
  requirePermission("SAMPLE_COLLECT", "SAMPLE_RECEIVE", "ORDER_CREATE"),
  orderIdParamSchema,
  getTripByOrder
);

logisticsPublicRouter.get("/track/:bookingId", publicTrackRateLimiter, bookingIdParamSchema, getPublicTrack);

export { logisticsRouter, logisticsPublicRouter };
