import { logger } from "../../common/logger/logger";
import { auditRepository } from "./audit.repository";
import { AuditAction, AuditLog } from "./audit.types";

type AuditInput = {
  userId: string | null;
  tenantId: string;
  action: AuditAction;
  entity: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
};

type ListInput = {
  tenantId: string;
  startDate?: string;
  endDate?: string;
  userId?: string;
  action?: AuditAction;
  entity?: string;
  search?: string;
  page: number;
  limit: number;
};

/** Any key that looks like a credential, secret or identifier is dropped before it is stored. */
const SENSITIVE_KEY = /pass(word|wd)?|secret|token|authorization|cookie|pin|passcode|aadhaar|ssn|signature|licen[cs]e/i;

const sanitizeObject = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(sanitizeObject);
  }
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).reduce<Record<string, unknown>>((acc, [key, val]) => {
      if (SENSITIVE_KEY.test(key)) {
        return acc;
      }
      acc[key] = sanitizeObject(val);
      return acc;
    }, {});
  }
  return value;
};

/** Map audit action to the appropriate pino log level. */
const auditLogLevel = (action: AuditAction): "info" | "warn" | "error" => {
  switch (action) {
    case "PAYMENT_FAILED":
    case "PATHOLOGIST_REJECTED":
      return "warn";
    case "DELETE":
      return "warn";
    case "LOGIN":
    case "LOGOUT":
    case "CREATE":
    case "UPDATE":
    case "REPORT_GENERATED":
    case "PAYMENT_ACTION":
    case "PAYMENT_ADDED":
    case "INVOICE_CLOSED":
    case "REFUND_ISSUED":
    case "PATHOLOGIST_VERIFIED":
    case "REPORT_DISTRIBUTED":
      return "info";
    default:
      return "info";
  }
};

export const auditService = {
  log(input: AuditInput): AuditLog {
    const sanitized = (sanitizeObject(input.metadata ?? {}) as Record<string, unknown>) ?? {};
    const log = auditRepository.create({
      userId: input.userId,
      tenantId: input.tenantId,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      metadata: sanitized
    });

    const level = auditLogLevel(input.action);
    logger[level](
      {
        audit: true,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId ?? null,
        userId: input.userId,
        tenantId: input.tenantId
      },
      `AUDIT ${input.action} ${input.entity}`
    );

    return log;
  },
  list(input: ListInput): { items: AuditLog[]; total: number; page: number; limit: number } | Promise<{ items: AuditLog[]; total: number; page: number; limit: number }> {
    return Promise.resolve(auditRepository.list(input)).then((result) => ({
      items: result.items,
      total: result.total,
      page: input.page,
      limit: input.limit
    }));
  }
};
