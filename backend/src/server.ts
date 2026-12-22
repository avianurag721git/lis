import type { Server } from "http";
import { app } from "./app";
import { env } from "./config/env";
import { logger } from "./common/logger/logger";
import { connectMongo } from "./database/mongo";
import {
  initAuthUserCache,
  loadAllTenantPermissionOverrides,
  seedDemoAuthUserIfEnabled,
  seedSuperAdminIfEnabled
} from "./modules/auth/auth.service";
import { seedProductionAuthUsers } from "./modules/auth/productionUsers.seed";
import {
  startFailedJobsRetryJob,
  startPaymentReconciliationJob
} from "./modules/payment/application/payment.reconciliation";
import { ensureLabOpsSchema } from "./database/ensureLabOpsSchema";
import { initRealtime } from "./realtime/sampleEvents";
import { startAnalyzerSocketServer, stopAnalyzerSocketServer } from "./modules/hl7-astm";
import { validateEnv } from "./config/validateEnv";

// Validate environment before starting
validateEnv();

/**
 * Everything the API depends on is prepared BEFORE the port opens, so no request can be served
 * against a missing schema or an empty auth cache. Any failure here is fatal.
 */
const bootstrap = async (): Promise<void> => {
  await ensureLabOpsSchema();
  await initAuthUserCache();

  try {
    await connectMongo();
  } catch (err) {
    logger.warn({ err }, "MongoDB optional connect skipped");
  }

  // Demo accounts only when explicitly enabled (never in production; validateEnv enforces this).
  if (env.authSeedDemoUser) {
    await seedDemoAuthUserIfEnabled();
    await seedSuperAdminIfEnabled();
    await seedProductionAuthUsers();
  }
  await loadAllTenantPermissionOverrides();
};

let server: Server | null = null;

bootstrap()
  .then(() => {
    server = app.listen(env.port, () => {
      logger.info({ port: env.port, nodeEnv: env.nodeEnv }, "API server listening");
    });
    initRealtime(server);
    startAnalyzerSocketServer();
    startPaymentReconciliationJob();
    startFailedJobsRetryJob();
  })
  .catch((err) => {
    logger.error({ err }, "Bootstrap failed; not starting the API");
    process.exit(1);
  });

const shutdown = (signal: NodeJS.Signals): void => {
  logger.info({ signal }, "Graceful shutdown requested");
  void stopAnalyzerSocketServer().finally(() => {
    if (!server) {
      process.exit(0);
      return;
    }
    server.close(() => {
      process.exit(0);
    });
  });
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
