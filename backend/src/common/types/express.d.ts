import { UserRole } from "../../modules/auth/auth.types";
import type { Permission } from "../../modules/auth/permissions";
import type { SaasRequestContext } from "../../modules/saas/saas.types";
import type { KioskDevice } from "../../modules/kiosk/kiosk.device";

declare global {
  namespace Express {
    interface Request {
      authUser?: {
        userId: string;
        email: string;
        role: UserRole;
        tenantId: string;
        permissions: Permission[];
        name?: string;
      };
      tenantId?: string;
      saasContext?: SaasRequestContext;
    }

    interface Locals {
      /** Set by `requireKioskDevice` on public kiosk routes. */
      kioskDevice?: KioskDevice;
      /** Set by the HL7/ASTM HTTP device auth middleware. */
      analyzerTenantId?: string;
    }
  }
}

export {};
