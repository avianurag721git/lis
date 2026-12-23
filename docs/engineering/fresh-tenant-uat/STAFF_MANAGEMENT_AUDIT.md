# Staff management audit

Defect: D11 (no way to create staff in the UI).

## Behaviour

Page: `/settings/staff` (SETTINGS_MANAGE). API under `/users`, guarded by lab manager / tenant admin / super admin.

| Action | Endpoint | Rules |
|---|---|---|
| List | `GET /users` | Tenant staff only; patients excluded |
| Create | `POST /users` | Name, email, role. The server generates a 16-character temporary password without look-alike characters and returns it **once**. It is never listed or logged. The account must change it at first sign-in |
| Edit name / role | `PATCH /users/:userId` | Only a lab manager can grant LAB_MANAGER; you cannot remove your own manager role (`SELF_DEMOTION`) |
| Deactivate / reactivate | `POST /users/:userId/active` | Deactivation revokes sessions immediately. You cannot deactivate yourself (`SELF_DEACTIVATION`), and the last active lab manager cannot be deactivated. Past work and signatures stay on record |
| Reset password | `POST /users/:userId/reset-password` | New one-time password, forced change, sessions revoked; inactive accounts must be reactivated first (`USER_INACTIVE`) |

Enforcement:
- A temporary password only allows `POST /auth/change-password`. Every other call returns 403 `PASSWORD_CHANGE_REQUIRED`.
- Inactive accounts get 403 `ACCOUNT_DISABLED` at login, and existing tokens get 401.
- Audit entries record the actor, target user id, role and the fact that a credential was issued. They never record the password (the sanitizer drops password, secret and token keys).

## Verification

- `e2e/staff-management.spec.ts` (demo tenant, 1 passed): create, one-time password, temporary-password lockout, forced change, old password refused, deactivate, login blocked, existing session revoked.
- Unit: `onboardingRules.test.ts`, which generates 500 temporary passwords: all policy-valid, no ambiguous characters, all unique.
- Final UAT section D on a new tenant: receptionist, phlebotomist, technician and pathologist created in the UI. Each changed their password at first sign-in, then worked only within their role in section G.
