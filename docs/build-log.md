# Build and AI usage log

| Date | Scope / AI used | Evidence | Next step |
|---|---|---|---|
| 2026-12-24 IST | GPT 6.2 Sol prepared the build handoff; no application code | Read official pilot brief/kickoff and TMS root docs; parsed 2,000 NDR rows and 300 sample rows for aggregate schema and distributions. Checked installed Node/npm and npm registry versions. No tenant created, TMS mutation attempted or app deployed. | P0: scaffold, probe disposable tenant, capture redacted response contracts, provision hosting. |

## P0 — 2026-12-24, 17:10–17:25 IST

GPT 6.2 Sol scaffolded and tested the workspaces. No entrant review, repo publication, hosting purchase, or submission was performed.

| Scope / paths | Evidence |
|---|---|
| `package.json`, `package-lock.json`, `.node-version`, `tsconfig.json`, `server/`, `shared/`, `web/` | Node 24.18.0 / npm 11.16.0: clean `npm ci`, `npm run typecheck`, `npm test` (4 passed), and `npm run build` passed. Latest stable MongoDB npm driver resolved to 8.0.0; `mongo:latest` reported server 9.0.9. `npm run dev` served the landing and JSX and proxied a successful `/readyz` on loopback. |
| `Dockerfile`, `.dockerignore`, `.github/workflows/ci.yml`, `scripts/mongo.integration.ts`, `scripts/smoke-docker.sh` | Executed the workflow commands locally; hosted CI not run. Docker no-cache production build and real replica-set integration (1 passed). The running image served HTML and its JS, stayed live while a paused Mongo returned readiness 503, recovered to 200, and retained the same startup marker across an app-container restart. |
| `scripts/tms-probe.ts`, `server/src/tms.ts`, `docs/tms-and-api.md` | Live disposable sandbox: separate seed pages, terminal null cursor, exact AWB hit/miss, and shipment timeline. `status=closed` did not hide an open AWB row; read the returned status. Verified fresh NDR creation, positive/negative serviceability, write/readback for all five actions, and same-key reattempt replay. Earlier disposable runs also saw address 422 for an unserviceable sample and a transient read 500. No private values or credentials retained. Production retry scheduling and lost-response recovery remain unimplemented. |
| `scripts/pilot.ts`, `.env.example`, `README.md`, `ARCHITECTURE.md` | `PILOT_DATA_DIR=<private extract> npm run eval:pilot` parsed all 300 rows, reproduced the aggregate action/language counts, and produced no predictions or accuracy score. Setup, limitations, and owner deployment steps documented. |

**P0 exit gate:** clean Docker/production build and live sandbox NDR by AWB **verified**. Public HTTPS readiness and restart persistence on hosted Atlas are **pending**, not inferred from local results. Owner to approve/provision a single always-on Docker service, configure the Atlas project/database role and outbound network allowlist, and set `MONGODB_URI` in the host secret store, `MONGODB_DB`, and `NODE_ENV=production`; use platform `PORT` and `/readyz`. Then verify HTTPS, readiness, and marker persistence in the deployed instance before marking P0 complete. No TMS or model credentials are needed on the host for P0.

## Milestones

- [ ] P0 — local skeleton and live TMS contract checks done; hosted readiness and persistence pending
- [ ] P1 — thin complete vertical slice
- [ ] P2 — coverage and safety
- [ ] P3 — ops workflow and judge UX
- [ ] P4 — eval, release and walkthrough

For each session append: date/time IST, changed paths, model/tool use (if any), what the entrant independently reviewed, commands and results, live/redacted evidence, open risks, next action. For each assumption from the specs record `verified`, `changed`, or `still unknown` with a short explanation. Never include bearer, customer text or raw TMS response examples.
