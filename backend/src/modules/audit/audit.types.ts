export const AUDIT_ACTIONS = [
  "CREATE",
  "UPDATE",
  "DELETE",
  "LOGIN",
  "LOGIN_FAILED",
  "LOGIN_BLOCKED_INACTIVE",
  "LOGOUT",
  "PASSWORD_CHANGED",
  "PASSWORD_RESET",
  "USER_DEACTIVATED",
  "USER_ACTIVATED",
  "REFUND_COMPLETED",
  "REFUND_REJECTED",
  "BILL_CANCELLED",
  "REPORT_GENERATED",
  "PAYMENT_ACTION",
  "PAYMENT_ADDED",
  "PAYMENT_FAILED",
  "INVOICE_CLOSED",
  "REFUND_ISSUED",
  "PATHOLOGIST_VERIFIED",
  "PATHOLOGIST_REJECTED",
  "REPORT_DISTRIBUTED"
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export type AuditLog = {
  id: string;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  tenantId: string;
  action: AuditAction;
  entity: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  timestamp: string;
};
