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

## Atlas-only update — 2026-12-24, 17:30 IST

GPT 6.2 Sol updated `server/src/config.ts`, tests, `.env.example`, `package.json`, Docker smoke/CI, and setup docs. `NODE_ENV` now selects `dellivery_ndr_dev`, `dellivery_ndr_test`, or `dellivery_ndr_prod`; non-Atlas URIs and conflicting database names are rejected. Integration uses only `MONGODB_TEST_URI` and does not drop the test database. `Dockerfile` packages the React/Express app only; no MongoDB container is started by the current scripts or CI. The earlier local Mongo evidence above is historical, not an Atlas result.

`npm ci`, typecheck, 11 tests, Vite build, and the credential-free production image smoke passed. `npm run test:integration` correctly refused to run without the Atlas test URI; Atlas integration and deployed readiness remain unverified. Next: configure three database-scoped Atlas users and allow the relevant networks as described in `README.md`. No entrant review, hosted CI run, or deployment in this update.

## Atlas development verification — 2026-12-24, 17:37 IST

The entrant configured the ignored `.env` for development. GPT 6.2 Sol ran a local Express process against Atlas `dellivery_ndr_dev`: `/healthz` and `/readyz` returned 200, the `unique_service` startup index existed, and the startup marker retained its `_id` and `initializedAt` across a process restart. No connection string or database identifiers from the marker were printed. The dedicated test URI was not configured, so `dellivery_ndr_test` integration and hosted production HTTPS/readiness/restart checks remain pending.

## Atlas test verification — 2026-12-24, 17:39 IST

At the entrant's direction, the ignored `.env.test` reuses the non-production Atlas URI while the test harness selects `dellivery_ndr_test`. `npm run test:integration` passed (1 test): the Atlas test database initialized its startup index and preserved the marker across reconnect. The credential was not printed or committed. Hosted HTTPS readiness and persistence are the remaining P0 gate.

## Render public HTTPS verification — 2026-12-24, 22:49 IST

The entrant supplied the Render URL. External HTTPS GET checks against `https://dellivery-ndr-rescue-nlbh.onrender.com` returned 200 for the landing page, its same-origin JavaScript asset, `/healthz` (`ok`), and `/readyz` (`ready`). The health response alone does not identify the database or confirm the hosting plan.

## Render restart persistence — 2026-12-24, 22:57 IST

The entrant restarted the Render service and confirmed the `ndr-rescue` marker in `dellivery_ndr_prod.app_metadata` had the same `_id` and `initializedAt` before and after the restart. No raw values were shared. An independent HTTPS recheck returned `200 {"status":"ready"}` after the restart. The host's no-sleep plan was not independently checked.

## P1 — 2026-12-24, 23:01–23:15 IST

Committed the P0 verification docs locally as `243ee21` before starting P1. GPT 6.2 Sol implemented the reschedule slice; no model runs in the application. No P1 deployment, publishing, or entrant P1 review was performed.

| Scope / paths | Evidence |
|---|---|
| `server/src/eval-routes.ts`, `eval-tms.ts`, `eval-secrets.ts`, `reschedule.ts`, `web/src/chat.jsx`, `shared/src/chat.ts` | Added exact judge POSTs and minimal capability chat gated by `ENABLE_EVAL_API`. Unit coverage includes IST rollover, day window/Sundays, ambiguous/negative input, credential isolation, flags, and Retry-After parsing. `npm ci`, `npm run typecheck`, `npm test` (26 passed), `npm run build`, and app-only `bash scripts/smoke-docker.sh` passed. |
| `server/src/eval-service.ts`, `runtime.ts`, `tms.ts`, `scripts/p1.integration.ts`, `scripts/p1-test-server.ts` | `npm run test:integration` (2 passed) used `dellivery_ndr_test`. Concurrent starts returned one conversation. A fake HTTP TMS saw the majority-persisted command, made one booking, dropped its TCP reply, and the first Express process was killed before finalization. A concurrent caller received pending, not success. The restarted process replayed exactly the same header/body; **two HTTP attempts, one logical booking, one committed timeline event**. The Atlas request window retained the outbound starts across restart. |
| `scripts/p1-smoke.ts`, `docs/tms-and-api.md` | `P1_BROWSER_BIN=/usr/bin/chromium npm run smoke:p1` passed on loopback against real Atlas test and a fresh disposable TMS tenant. Both judge routes returned 200, the synthetic booking for 2026-12-25 morning IST was confirmed, and an independent shipment GET returned `REATTEMPT_SCHEDULED`, the exact `next_attempt`, and one schedule event. Chromium rendered the opening and the booked timeline. No privileged credentials, customer values, AWBs or chat capabilities were recorded. |

**Verified:** live sandbox accepted the P1 command and independent readback matched; controlled fake replay survived process loss. **Changed:** P1 uses a single atomic Mongo aggregate for conversation/command/events, rather than separate collections with transactions. **Still unknown:** live upstream replay lifetime and the deployed P1 route behavior. Keep one app instance and stable evaluator secrets; bounded retries park ambiguity, and P2 flows/ops are intentionally absent.

**P1 deploy requirement at handoff:** Deploy P1 with `ENABLE_EVAL_API=true` and independent stable base64 `TENANT_KEY_ENCRYPTION_KEY` / `FINGERPRINT_SECRET`, then run the deployed smoke. No TMS or model key needs to be configured on the host. See the deployment result below.

## P1 deployed verification — 2026-12-24, 23:34 IST

The first Render deploy of `75f2050` exited on invalid evaluator secrets. With the entrant's approval, updated only `ENABLE_EVAL_API` and the two evaluator secrets using Render MCP, then used the Render CLI to deploy that exact commit. Deploy `dep-dcmlt1v40ujc73bcsm3g` reached `live`; public `/readyz` returned 200. `P1_SMOKE_URL=https://dellivery-ndr-rescue-nlbh.onrender.com npm run smoke:p1` passed against a new disposable tenant: both judge requests returned 200, the booking for 2026-12-25 morning IST was confirmed, and the app timeline and independent shipment GET each showed exactly one schedule event. No secret, tenant identifier, or customer data was recorded. P2 was not started.

## Milestones

- [x] P0 — skeleton, live TMS contract probe, Atlas dev/test, public HTTPS readiness, and hosted restart persistence verified
- [x] P1 — judge-to-TMS reattempt, local crash recovery, and deployed disposable-tenant smoke verified
- [ ] P2 — coverage and safety
- [ ] P3 — ops workflow and judge UX
- [ ] P4 — eval, release and walkthrough

For each session append: date/time IST, changed paths, model/tool use (if any), what the entrant independently reviewed, commands and results, live/redacted evidence, open risks, next action. For each assumption from the specs record `verified`, `changed`, or `still unknown` with a short explanation. Never include bearer, customer text or raw TMS response examples.
