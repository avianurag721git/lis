# Performance audit

Date: 2026-12-23

## Measured

| Check | Result |
| --- | --- |
| `GET /health` | Responded immediately after boot; uptime ~730s at 2026-12-23T07:35Z |
| `GET /health/ready` | Database and Redis ok earlier in the session |
| API cold start | Schema ensure against Neon took on the order of two minutes before listen |
| Frontend | Vite dev server on 5173 returned HTTP 200 |

## Not measured

- k6 load at 10/25/50/100 users. Not run, because the only available database is the shared Neon development instance.
- Query plans, slow-query log, connection-pool saturation.
- Production bundle size was measured: main JS chunk 1,852.34 kB (519.95 kB gzip). Vite warned that the chunk exceeds 500 kB.
- PDF generation latency.
- Memory leak soak.

## Observed risks

1. Boot-time schema replay is slow on a remote database and blocks readiness.
2. Analytics cache TTL defaults to 60 seconds; dashboard freshness was not compared to SQL.
3. Frontend includes charting, maps, PDF, and canvas libraries. Bundle impact is unmeasured.
4. No pagination on several list endpoints was confirmed in this continuation; patient list accepts `q` but a hard cap was not re-read here.

## Acceptance criteria for the next environment

On a dedicated staging database, record p95 for login, patient search, order book, sample receive, result save, and PDF generate at 10 concurrent users. Do not load-test Neon production or this shared development cluster.
