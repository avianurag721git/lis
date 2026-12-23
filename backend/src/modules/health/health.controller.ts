import { Request, Response } from "express";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { db } from "../../database/postgres";
import { env } from "../../config/env";
import { getRedis } from "../../common/cache/redis.client";

type HealthResponse = {
  status: "ok" | "degraded";
  service: string;
  timestamp: string;
  uptime: number;
  checks?: {
    database: "ok" | "error" | "unconfigured";
    redis: "ok" | "error" | "unconfigured";
  };
};

export const getHealth = (_req: Request, res: Response<HealthResponse>): void => {
  res.status(HTTP_STATUS.OK).json({
    status: "ok",
    service: "diagnostic-lab-backend",
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
};

export const getReady = async (_req: Request, res: Response<HealthResponse>): Promise<void> => {
  let database: "ok" | "error" | "unconfigured" = env.databaseUrl ? "error" : "unconfigured";
  let redis: "ok" | "error" | "unconfigured" = env.redisUrl ? "error" : "unconfigured";

  if (env.databaseUrl) {
    try {
      await db.query("SELECT 1");
      database = "ok";
    } catch {
      database = "error";
    }
  }

  if (env.redisUrl) {
    try {
      const client = getRedis();
      if (client) {
        if (client.status !== "ready") {
          await client.connect();
        }
        const pong = await client.ping();
        redis = pong === "PONG" ? "ok" : "error";
      }
    } catch {
      redis = "error";
    }
  }

  const ready = database === "ok" && (redis === "ok" || redis === "unconfigured");
  res.status(ready ? HTTP_STATUS.OK : HTTP_STATUS.SERVICE_UNAVAILABLE).json({
    status: ready ? "ok" : "degraded",
    service: "diagnostic-lab-backend",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    checks: { database, redis }
  });
};
