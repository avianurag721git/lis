# Testing strategy

Date: 2026-12-23

## Layers in use

| Layer | Tool | Command | What it covers |
| --- | --- | --- | --- |
| Unit | `tsx` + `node:assert` (existing style) | `npm run test:unit` | Formula engine, report layout types, discount math, dashboard routing, patient identity matching, role permissions |
| Typecheck | `tsc` | `npx tsc -p backend/tsconfig.json --noEmit` and `npx tsc -b frontend` | Both passed on 2026-12-23 |
| API smoke | Manual PowerShell against the running API | See `E2E_WORKFLOW_RESULTS.md` | Login, RBAC, patient identity, order, collect, receive, result queue, health |
| Browser | Playwright (`e2e/lab-happy-path.spec.ts`) | `npm run test:e2e` | Full UI happy path. Selector drift caused a failure; selectors were updated to the current booking, receiving, and sign-off UI |

Vitest, Supertest, axe-core, and k6 are **not** installed. Adding a second unit runner on top of the existing `tsx` assertions would duplicate the current tests. Integration tests that mutate the database must use a dedicated test database. This session used the configured development Neon database and only created synthetic patients and one synthetic order. No production database was targeted, and no destructive reset was run.

## Isolation rules

- Synthetic names prefixed `QA` or `E2E`.
- Unique mobile numbers.
- Do not delete historical clinical rows to “clean up”.
- Do not point `DATABASE_URL` at a production cluster.
- Playwright reuses an already-running API and Vite when `reuseExistingServer` is true.

## Coverage targets (not yet met)

Critical clinical and billing rules should reach high branch coverage. Current automated coverage is a small set of pure functions plus one browser workflow. It is not 80% of the application. Do not treat the passing unit suite as production proof.

## CI

`.github/workflows/ci.yml` now installs dependencies, runs `npm run test:unit`, then builds backend and frontend, on Node 26 (matching `engines`). `npm audit` is non-blocking. Playwright is not in CI because it needs browsers and a database.
