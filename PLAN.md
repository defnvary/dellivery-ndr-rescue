# Build plan — prioritize live behavior over feature count

Deadline in the brief: 27 Dec, 23:59 IST. Use time blocks from now, not backdated commits. Reserve the last half-day for incognito/live checks, submission and walkthrough rehearsal. Live deployment must remain up through 31 Jan.

## Stack and repo shape

Node 24 LTS (local `24.18.0`), npm workspaces `web/`, `server/`, `shared/` (shared schemas/domain types only), MongoDB Atlas replica set. Vite SPA built into Express static hosting. Tailwind/UI frameworks are optional and not needed; plain CSS, accessible controls, React state and ordinary fetch/polling suffice. Native TypeScript tooling or `tsx` for dev, Vitest for deterministic/unit/integration, Playwright for a small browser smoke; native fetch and Mongo driver. No ODM, Redis, ORMs, vector DB, external queue, Twilio, or separate web deployment in the critical path. Current npm `latest` observed in this environment: React `19.3.1`, Vite `8.4.6`, Express `5.3.0`, MongoDB driver `8.0.0`, TypeScript `7.1.2`, Zod `4.6.7`. Recheck registry and peer/engine compatibility at scaffold time (including React DOM/Vite plugin/types); pin compatible stable releases, commit lockfile, prove `npm ci` + build on Node 24 rather than forcing peer deps.

Recommended scripts: `dev`, `build`, `start`, `typecheck`, `lint`, `test`, `test:integration`, `test:e2e`, `eval:pilot`, `smoke:tms`. Keep env/server secrets out of the Vite bundle. Follow the API, state, metric and security specs in `docs/` and `ARCHITECTURE.md`.

## P0 — Contracts + deployable skeleton (first 3–4 hours)

- Scaffold workspaces, CI (install, typecheck, tests, build), root Dockerfile (multi-stage) or equivalent, and dependency/readiness endpoints. Wire Atlas + indexes at startup. Provider/tenant creds belong only in host secrets.
- Probe disposable sandbox: create tenant, list pages, filter AWB, shipment status/timeline, create fresh NDR, pincode validation, and response shapes for actions. Record sanitized facts in `docs/tms-and-api.md`; avoid filling the repo with raw probe results. Baseline dry fixture evaluation from pilot schema; no models needed here.
- Deploy a skeleton early to a no-sleep Node web service with Atlas (e.g. paid always-on Render if approved); verify HTTPS and restart persistence before spending time polishing UI. Ask owner for credentials/hosting approval now, do not buy services on their behalf.
- **Gate:** clean Docker/prod build; public readiness; at least one live sandbox NDR read by AWB; deploy steps and limitations recorded.

## P1 — Thin but complete vertical slice (next 6–8 hours)

- Scaffold domain reducer, persistent conversations/messages/timeline, TMS read lane + action ledger, synchronous eval endpoints, and customer chat. First ship unreachable → a valid IST slot → real reattempt → human-readable confirmation after success → timeline. Make repeated start idempotent per tenant + NDR. Add soft/hard request budgets and pending outcomes.
- Simulate `commit then throw` in fake TMS; test same persisted key/body across restart and concurrent requests. Live smoke safely with a disposable tenant. Retain all provider-specific/TMS DTOs at the boundary.
- **Gate:** `POST /api/eval/conversations`, reply route, and TMS readback work together on the deployed build; no duplicate delayed reschedule.

## P2 — Coverage and safety (next 8–12 hours)

- Add other reason paths: address + serviceability, wrong order/refusal + confirmation to RTO, prepaid consent; add native Hindi/Tamil and Hinglish. Implement grounded date/parser handling, STOP override, abuse/no-promise/off-topic, readback confirmations, privacy-filtered optional model extractor, no-provider path, one durable reminder then escalation. Sandbox outcomes don't imply delivery or payment succeeded.
- Add tenant-scoped poller with cursor/checkpoint, dedupe, backpressure and a bounded live pilot cohort so demo ingest does not blast 2,000 messages. Background work shares rate budget with conversation turns. Protect eval credential storage and visibility boundary; ship sanitized synthetic seeds only.
- **Gate:** full TMS semantic/write/readback test matrix; negative/safety cases and language switches; real pincode positive and negative probes; sandbox writes identical under lost response; fake-clock reminder and STOP tests.

## P3 — Ops workflow and judge UX (next 6–8 hours)

- Ops list with status/reason/brand/language/aging filters, detail + timeline, action/write status, takeover/release, authenticated notes/sends, metrics as defined in architecture; protect customer transcript and isolate judge tenants. Use accessible loading, empty and degraded/error states. Public landing with direct judge instructions, customer demo and test ops login. Synthetic demo with scripted walkthrough, not a fake success count.
- **Gate:** one Playwright flow for customer and ops, including takeover against bot; real sandbox demo smoke in incognito with fresh state. Validate health/restart, rejection on unauthorized access, eval flag behavior and no leaked secrets.

## P4 — Score improvements and submission (remaining time)

- Run all 300 fixture conversations and improve broad intent/entity coverage on training slice; hold out fixed validation slice, report overall/per-language/per-action and safety floor. Finish cost per rescue and two example brand configs if time; specify limitations. Live serviceability and Hindi/Tamil-script are bonus paths already aligned with core. Skip voice; it adds outbound delivery, consent and operational scope for little confidence under deadline.
- Do not chase UI polish until real write-back, STOP, idempotency and live routes work. Under time pressure keep localized templates and a minimal ops list/detail, then drop extras; do not bypass validation to win dataset points.
- **Gate:** execute `docs/release-and-walkthrough.md`, report evidence/known gaps, and have entrant verify repository + live links themselves before submission.
