/**
 * Platform auth endpoints — exclusively for SUPER_ADMIN login.
 * These bypass `requireTenant` and always operate on tenantId:"platform".
 */
import { Router } from "express";
import { z } from "zod";
import { validate } from "../../common/middleware/validate.middleware";
import {
  authCredentialRateLimiter,
  authSessionRateLimiter
} from "../../common/middleware/rateLimit.middleware";
import { authenticate } from "../../common/middleware/auth.middleware";
import { platformLogin, platformLogout, platformMe, platformRefresh } from "./platformAuth.controller";

const platformLoginSchema = z.object({
  body: z.object({
    email: z.string().trim().email(),
    password: z.string().min(8).max(72)
  })
});

const platformRefreshSchema = z.object({
  body: z
    .object({ refreshToken: z.string().min(20).optional() })
    .optional()
    .default({})
});

const platformAuthRouter = Router();

/** No requireTenant — platform admins live on tenantId:"platform" */
platformAuthRouter.post("/login", authCredentialRateLimiter, validate(platformLoginSchema), platformLogin);
platformAuthRouter.post("/refresh", authSessionRateLimiter, validate(platformRefreshSchema), platformRefresh);
platformAuthRouter.get("/me", authenticate, platformMe);
platformAuthRouter.post("/logout", authSessionRateLimiter, authenticate, platformLogout);

export { platformAuthRouter };
