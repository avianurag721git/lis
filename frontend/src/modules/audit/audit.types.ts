export type AuditAction =
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "LOGIN"
  | "LOGOUT"
  | "REPORT_GENERATED"
  | "PAYMENT_ACTION"
  | "PAYMENT_ADDED"
  | "PAYMENT_FAILED"
  | "INVOICE_CLOSED"
  | "REFUND_ISSUED"
  | "PATHOLOGIST_VERIFIED"
  | "PATHOLOGIST_REJECTED"
  | "REPORT_DISTRIBUTED";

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
