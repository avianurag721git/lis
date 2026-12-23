# Security audit

Date: 2026-12-23  
Method: source review plus limited live API checks. This is not a penetration test and not a HIPAA, NABL, or ISO 15189 certification.

## Controls that exist

| Control | Evidence |
| --- | --- |
| Password hashing | bcrypt cost 12 |
| JWT access + httpOnly refresh | Auth routes; refresh rotation |
| Production secret checks | `validateEnv()` rejects weak JWT/encryption keys and demo seed in production |
| Helmet, CORS allow-list, CSP | `app.ts` |
| Rate limits | Global API, auth, report download, kiosk, public track |
| RBAC | Permission middleware on clinical routes; receptionist blocked from lab-results (403 observed earlier) |
| Tenant header | `requireTenant` on clinical routes |
| Report verification | Bare order id does not validate; QR token required |
| Public home-collection track | Now requires last 4 digits of the registered mobile |
| Audit table | UPDATE/DELETE blocked by trigger |
| National ID | AES-256-GCM; masked unless lab manager / super admin |
| Error handler | Production 500s do not return SQL or stacks |
| Analyzer device ingest | Per-device key bound to a tenant |

## Findings

### Critical

None newly confirmed as an unauthenticated clinical data dump after the public-track and report-verify fixes. Residual critical risk remains if production is started with development fallback secrets; `validateEnv` is supposed to prevent that and was not re-run in production mode this session.

### High

1. **No account lockout and no password reset.** Brute force is only IP/window rate limited.
2. **PHI name, phone, and DOB are plaintext** in PostgreSQL. Encryption covers national ID and report files, not the demographic row.
3. **Development fallbacks** exist in `env.ts` for JWT and encryption keys. Safe only when production validation actually runs.
4. **Public PATIENT registration** can create accounts. It cannot create staff roles without an authorized caller.
5. **Trial onboard** is public and rate limited. A successful call creates a real tenant. Not executed against Neon in this session.
6. **Audit gaps** mean clinical changes can occur without an immutable record.

### Medium

1. Development error responses include stacks.
2. Dual billing increases the chance of inconsistent financial state.
3. OCR sends document images to an external model when configured.
4. Legacy report file path handling should be treated as untrusted if `storageUri` can be influenced. Not re-exploited this session.
5. Cross-tenant FKs are not composite.

### Low

1. `GET /hl7-astm/health` is unauthenticated and only reports whether the gateway is enabled.
2. WhatsApp verify token has a development default.

## PHI handling

Report PDFs are encrypted at rest. Downloads require auth or a passcode plus a second factor. Public verify returns validity, not the full clinical PDF, when the token is missing. This session did not download a real patient report.

## What was not done

- Dependency CVE triage beyond a planned non-blocking `npm audit` in CI
- CSRF review of cookie refresh in a cross-site deployment
- File-upload malware scanning
- Secret scanning of git history

Do not claim the product is HIPAA compliant because these technical controls exist. Organizational policies, BAAs, access reviews, and backup encryption are outside this codebase.
