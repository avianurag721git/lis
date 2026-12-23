# Report template builder audit

Defect: D14 (labs could not create their own report templates).

## Design

- One implementation. The layout editor and live preview that used to sit in tenant settings now live only on `/settings/report-templates`. Tenant settings link there. The PDF engine-mode selector moved into the template.
- Tables: `report_layout_templates` (name, description, status DRAFT/ACTIVE/INACTIVE/ARCHIVED, default flag, department applicability, current version) and `report_layout_template_versions` (full layout + report mode + change note + author).
- Versions are immutable. A database trigger (`trg_report_layout_template_versions_immutable`) rejects UPDATE and DELETE. Saving a change publishes version N+1 and requires a change note. An optimistic `expectedVersion` check returns 409 `TEMPLATE_VERSION_CONFLICT` when two admins edit at once.
- Issued reports are immutable. `report_verifications` records `template_version_id` and the `file_path` of each issued PDF, and each issue is stored under its own key. Re-issuing after a template change creates a new file; the earlier PDF and its hash are untouched.
- Template resolution for a report (`resolveForReport`):
  1. An ACTIVE template whose departments cover the order's departments.
  2. Otherwise the default template.
  3. Otherwise the legacy tenant layout, so existing tenants are unchanged until they activate a template.
- The signer is always the pathologist who verified the results, taken from their own signing profile. It is never the user generating the PDF, so a template admin or lab manager cannot appear as the signer. If the verifying pathologist has no name on their profile, issuing returns 409 `SIGNER_PROFILE_INCOMPLETE`.
- Rules:
  - The default template must be ACTIVE.
  - The default cannot be deactivated or archived (`TEMPLATE_IS_DEFAULT`).
  - Archiving is final; an archived template cannot be edited.
  - Names are unique per tenant (`TEMPLATE_NAME_TAKEN`).
- Access: LAB_MANAGER / TENANT_ADMIN / SUPER_ADMIN with SETTINGS_MANAGE. Receptionists get 403. Every create, publish, status change, default change, duplicate and detail edit is audited (entity `ReportTemplate`).

## API

`GET /report-templates`, `GET /report-templates/lab-layout`, `POST /report-templates`, `GET /report-templates/:id`,
`GET /report-templates/:id/versions/:version`, `POST /report-templates/:id/versions`, `PATCH /report-templates/:id`,
`POST /report-templates/:id/duplicate`, `POST /report-templates/:id/status`, `POST /report-templates/:id/default`.
`/report-templates` is proxied in `frontend/vite.config.ts` and `nginx.conf`.

## Verification

`e2e/report-templates.spec.ts` (20 steps, 1 passed on the demo tenant) covers:
- Create from the lab layout, duplicate-name refusal, publish v2 with a change note, and read-only preview of v1.
- Activate, make default, default archive refused (409), duplicate, and department applicability.
- Receptionist 403.
- Issue a PDF. The signer is the verifying pathologist, not the manager, checked by extracting the PDF text with pypdf. The PDF records `template_version_id`.
- Publish v3 and re-issue: a new verification row with v3 and a new file path, while the first PDF row, hash and file are unchanged.
- The database refuses UPDATE and DELETE on a version row.

Final UAT section E: a new tenant creates a blank template, activates it and makes it default in the UI. Section G issues a report with it.
