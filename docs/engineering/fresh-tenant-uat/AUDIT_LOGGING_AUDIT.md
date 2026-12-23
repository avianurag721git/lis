# Audit logging audit

Requirement: audit logging is tenant-scoped and never stores a patient's name, phone or date of birth.

## Mechanism

- One writer: `auditService.log({ userId, tenantId, action, entity, entityId, metadata })`. Rows are tenant-scoped, and `GET /audit-logs` (SETTINGS_MANAGE) filters by the caller's tenant. Mutations of audit rows are refused, and an immutability trigger exists.
- Metadata passes through `sanitizeAuditMetadata` (`backend/src/modules/audit/auditSanitize.ts`) at any depth before it is stored. It drops:
  - credential-like keys: password, secret, token, authorization, cookie, PIN, passcode, Aadhaar, SSN, signature, licence;
  - patient identity keys: `patientName`, `patient_phone`, `patientMobile`, `patientDob`, `patientAddress`, `patientEmail`, `phone`, `mobile`, `dob`, `dateOfBirth`, `address`.
- Writers reference patients by id or UHID only. The patient controller logs `{ uhid }` and the list of changed field names, never their values.

## Events added or confirmed in this remediation

| Area | Actions |
|---|---|
| Staff | `CREATE` / `UPDATE` User, `USER_ACTIVATED`, `USER_DEACTIVATED`, `PASSWORD_RESET` (never the password) |
| Catalog / pricing | `CREATE` / `UPDATE` CatalogTest with before/after values and the price change reason; starter install |
| Report templates | create, publish version, status, default, duplicate, details (entity `ReportTemplate`) |
| Onboarding | step acknowledgement, go-live |
| Billing | `BILL_CANCELLED` (reason, refund amounts), `REFUND_COMPLETED` (method, reference), `REFUND_REJECTED` (reason) |

## Residual risk

Cancel and refund reasons are free text typed by staff. Staff are told to give an operational reason; the system cannot prevent someone from typing a patient's name there. Mitigation: these fields are only visible to SETTINGS_MANAGE users in the tenant's audit log.

## Verification

- Unit (`onboardingRules.test.ts`): nested metadata with a patient name, phone, DOB, mobile and password keeps only safe keys (UHID, order id, amount, staff email, template name).
- Final UAT section H, new tenant:
  - The tenant audit log contains `BILL_CANCELLED` and `REFUND_COMPLETED`.
  - The full JSON contains neither synthetic patient's name, mobile number or DOB.
  - It contains no demo-tenant accounts, which confirms tenant scope.
  - The audit page shows the refund event.
