# Dellivery NDR Rescue

**Status:** [P3 is live on Render](https://dellivery-ndr-rescue-nlbh.onrender.com/). The sign-in-only [demo ops inbox](https://dellivery-ndr-rescue-nlbh.onrender.com/ops) uses a dedicated synthetic tenant. Production smoke checks passed for reschedule, address correction, prepaid, return and opt-out. Evaluator routes require the caller’s TMS key only to start, never an ops login. The local [P4 pilot report](docs/pilot-report.md) records 96.0% exact match, 15/15 STOP cases, and no unintended writes. P4 is live on Render at `6933780`; the live judge and incognito ops checks passed. The service remains on Free and may cold-start until the owner upgrades it to always-on.

## Configure Atlas

Use Node **24.18.0** and npm 11. The app uses the official MongoDB driver (`8.0.0`) and connects only to Atlas SRV endpoints. The Docker image contains the React build and Express app, not MongoDB.

The databases may share one Atlas cluster. Dev and test can reuse a non-production Atlas user with `readWrite` limited to those two databases. Production must use a separate user with `readWrite` only on `dellivery_ndr_prod`. In Atlas Network Access, allow the developer/test runner's outbound IP and the production host's outbound network as applicable.

| Environment | Database selected by the app | Where the scoped Atlas SRV URI goes |
|---|---|---|
| Development | `dellivery_ndr_dev` (`NODE_ENV=development`) | `MONGODB_URI` in ignored `.env` |
| Test | `dellivery_ndr_test` (`NODE_ENV=test` in the integration harness) | `MONGODB_TEST_URI` in ignored `.env.test` or the test process environment |
| Production | `dellivery_ndr_prod` (`NODE_ENV=production`) | `MONGODB_URI` in the host's runtime secret store |

Use the `mongodb+srv://` connection string from Atlas. Leave out the database name from the URI to use the same non-production URI for dev and test, or use the matching database name in each URI. `MONGODB_DB` is optional and may only confirm the name selected for that environment.

## Run locally

In ignored `.env`, set `NODE_ENV=development` and the **development** `MONGODB_URI`. Then run:

```sh
npm ci
npm run dev                   # http://127.0.0.1:5173; Vite proxies health/API to Express
npm run build && npm start    # http://localhost:3000; Express serves the built UI and API
```

Vite reloads UI changes; restart `npm run dev` after changing server code or configuration.

`GET /healthz` reports process liveness. `GET /readyz` returns `200` only after Mongo initializes and responds to a ping; otherwise it returns `503`. A failed initial Mongo setup exits nonzero so the host can restart it.

## Checks

```sh
npm run typecheck
npm test
npm run build
bash scripts/smoke-docker.sh  # clean app-only image build; no Atlas credentials needed
npm run smoke:tms             # live; creates a disposable sandbox tenant, then reads
npm run smoke:tms -- --actions # also creates fresh NDRs and writes in that throwaway tenant only
npm run smoke:p1               # local Express + Atlas test + real disposable TMS
npm run smoke:p2               # address, prepaid, return and STOP + redacted TMS readback
npm run smoke:p2:demo          # disposable live demo feed + capped enrollment/restart in Atlas test
npm run test:e2e               # build first; Chromium + fake HTTP TMS + Atlas test
npm run test:e2e:prod          # fresh Chromium contexts on Render; private .env.ops required
```

Optionally build first and set `P1_BROWSER_BIN=/path/to/chromium` for `smoke:p1` to check the rendered opening and booked timeline. After the owner deploys P1, run `P1_SMOKE_URL=https://<approved-host> npm run smoke:p1` to check the deployed build; this creates a new disposable TMS tenant and exercises the judge API.

Run `npm run test:integration` from an allowlisted network with `MONGODB_TEST_URI` configured. It checks startup persistence, crash recovery with a fake TMS, and P2 consent, STOP, silence jobs, tenant isolation, and pagination using `dellivery_ndr_test`. The tests never fall back to the dev URI or drop the database. Default CI runs only the credential-free checks and app-image smoke.

To replay the 300 pilot conversations, keep the [pilot pack](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip) outside Git or under ignored `data/pilot/`. With `MONGODB_TEST_URI` configured, run `PILOT_DATA_DIR=/path/to/private/extract npm run eval:pilot`. The runner calls the production conversation service with an in-process fake TMS and fixed IST clock; it never contacts the live sandbox or a model. Only redacted counts are emitted, and the isolated test records are cleaned up. `-- --schema-only` needs no Atlas access; `-- --dev` never scores the holdout.

## Deploy the skeleton (owner approval required)

1. Owner: approve an always-on Docker web service and its cost. Use the root `Dockerfile`, one instance, platform-provided `PORT` (or `3000`), and `/readyz` as the health check. Terminate HTTPS at the host; use the host-provided HTTPS URL.
2. Owner: allow the host's outbound network in Atlas. Configure the production-scoped `MONGODB_URI` in the host secret store and set `NODE_ENV=production`; the app selects `dellivery_ndr_prod`. Do not paste the URI in chat, Git, or build arguments. P0 needs no TMS or model credential on the host.
3. Verify HTTPS for `/`, `/healthz`, and `/readyz`. Check that the `app_metadata` document for `service: "ndr-rescue"` in `dellivery_ndr_prod` keeps the same `_id` and `initializedAt` across a host restart and that readiness recovers. These checks passed on the linked deployment. Do not expose Mongo directly or publish the metadata document.

## Enable and try the conversation flows

Set `ENABLE_EVAL_API=true`, `TENANT_KEY_ENCRYPTION_KEY`, and `FINGERPRINT_SECRET` in your private dev `.env` or the production host’s runtime secret store. Generate the two secrets separately with `openssl rand -base64 32`; keep them unchanged across restarts. Do not use `VITE_` variables. There is no global demo or model key. `EVAL_RETENTION_DAYS` defaults to 7.

Start a conversation through the judge POST route in [`docs/tms-and-api.md`](docs/tms-and-api.md) with an AWB and bearer from your disposable tenant. Open `/#chat=<conversation_id>` in the same app. This link is private: anyone who has it can view the timeline or reply. Send one clear day and slot, or give address fields as `house/flat and street; landmark; city; pincode`. Prepaid and a claimed wrong order ask for confirmation unless a supported instruction is explicit. **Check status** refreshes pending outcomes. STOP silences further replies immediately, before TMS opt-out is confirmed. No payment credentials are collected.

The app uses deterministic templates for English, Hinglish, Hindi and Tamil. It does not call a model, send payment links, or use an external messaging channel. Reminders and handoffs are app records, not external delivery notifications.

## Optional dedicated demo polling

Set `TMS_DEMO_API_KEY` to a dedicated sandbox key and `TMS_DEMO_AWBS` to explicitly allowed synthetic AWBs from that tenant. With either unset no enrollment occurs. `DEMO_ENROLLMENT_LIMIT` defaults to 10 and `TMS_POLL_INTERVAL_SECONDS` to 60. The poller follows saved page cursors through the open feed, dedupes by tenant/NDR, and never polls judge credentials. The judge router rejects the demo key and demo conversation IDs. Keep a single Render instance; demo enrollment assumes one poller. `TMS_DEMO_INITIAL_PAGE` can point to a known synthetic cohort page before the first checkpoint; subsequent polls follow the saved cursor and restart from page 1 at the end.

## Demo access and walkthrough

1. **Owner only:** Run `node scripts/judge-demo-access.ts` on the setup machine. It copies just the synthetic demo URL, email and password into ignored `private/judge-demo.env` (`0600`). Send those sign-in details through the private judge channel; do not share `.env.ops`, add the password to Git, or use a public submission field. This is an account for synthetic cases only; it grants no GitHub, Atlas, Render, live TMS, or evaluator access.
2. **Judge:** Open [Delivery ops on Render](https://dellivery-ndr-rescue-nlbh.onrender.com/ops) in a private window. Sign in with `demo-ops@example.test` and the demo-only password supplied privately. No local `.env.ops`, GitHub account, TMS key, or setup is required. The public login page does not reveal cases without a credential.
3. Filter to `CUSTOMER_NOT_REACHABLE`, open the case, and open **Open customer chat** in another private context. Use **Take over** in ops; a customer reply is visible in the ops transcript without a bot response or new bot write. Send a human reply, then **Check status** in the customer tab. Use **Release to bot**, then send a language preference such as “Please reply in English” to see automation resume without placing a shipment write.
4. Use **Refresh case** for live TMS state. Takeover does not cancel an outbound write already in flight. STOP prevents any further human or bot reply and works even when a TMS opt-out is pending. Avoid STOP or real write actions on the shared walkthrough case unless intentionally testing a disposable case; those actions are durable. Only synthetic demo cases are visible in ops.

For a fresh deployment use `node scripts/p3-prepare-demo.ts https://<approved-host>` from an allowlisted machine. It prepares a disposable synthetic cohort and an ignored `.env.ops` (`0600`). Set `APP_ORIGIN`, `OPS_DEMO_EMAIL`, `OPS_DEMO_PASSWORD_HASH`, `TMS_DEMO_API_KEY`, `TMS_DEMO_AWBS`, `DEMO_ENROLLMENT_LIMIT`, and `TMS_DEMO_INITIAL_PAGE` from that file in the host secret store; never upload the file or the plaintext `OPS_DEMO_PASSWORD`. Keep existing Atlas and evaluator secrets. Ops uses one salted password verifier, HTTP-only SameSite cookies (`Secure` on Render), exact-origin mutation checks, and a rate-limited login. No public sign-up or production/customer credential is needed.

## Specs and evidence

- [`PLAN.md`](PLAN.md) and [`ARCHITECTURE.md`](ARCHITECTURE.md) — milestone boundaries and shipped design.
- [`docs/tms-and-api.md`](docs/tms-and-api.md) — redacted live contracts and judge API.
- [`docs/agent-policy.md`](docs/agent-policy.md), [`docs/discovery.md`](docs/discovery.md), and [`docs/test-plan.md`](docs/test-plan.md) — behavior, pilot scope, and acceptance cases.
- [`docs/pilot-report.md`](docs/pilot-report.md), [`docs/build-log.md`](docs/build-log.md), and [`docs/release-and-walkthrough.md`](docs/release-and-walkthrough.md) — pilot scores, verification evidence, and release checklist.
