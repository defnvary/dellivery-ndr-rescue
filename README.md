# Dellivery NDR Rescue

**Status:** [P1 is live on Render](https://dellivery-ndr-rescue-nlbh.onrender.com/). The `CUSTOMER_NOT_REACHABLE` reattempt flow passed a deployed smoke test against a disposable TMS tenant, including independent shipment readback. Other conversation flows and the ops console are not implemented yet.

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
npm run smoke:p1                # local Express + Atlas test + real disposable TMS
```

Optionally build first and set `P1_BROWSER_BIN=/path/to/chromium` for `smoke:p1` to check the rendered opening and booked timeline. After the owner deploys P1, run `P1_SMOKE_URL=https://<approved-host> npm run smoke:p1` to check the deployed build; this creates a new disposable TMS tenant and exercises the judge API.

Run `npm run test:integration` from an allowlisted network with `MONGODB_TEST_URI` configured. It checks startup persistence and starts two successive Express processes against `dellivery_ndr_test` with a loopback fake TMS. The fake commits then loses the reply; the restarted app reuses the persisted key/body and finalizes once. The test never falls back to the dev URI or drops the database. Default CI runs only the credential-free checks and app-image smoke. It does not contact Atlas or TMS or use private fixtures. `PILOT_DATA_DIR=/path/to/private/extract npm run eval:pilot` validates and counts the 300 conversation fixtures without invoking an agent, contacting the TMS or logging row values. Keep the [pilot pack](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip) outside Git or under ignored `data/pilot/`.

## Deploy the skeleton (owner approval required)

1. Owner: approve an always-on Docker web service and its cost. Use the root `Dockerfile`, one instance, platform-provided `PORT` (or `3000`), and `/readyz` as the health check. Terminate HTTPS at the host; use the host-provided HTTPS URL.
2. Owner: allow the host's outbound network in Atlas. Configure the production-scoped `MONGODB_URI` in the host secret store and set `NODE_ENV=production`; the app selects `dellivery_ndr_prod`. Do not paste the URI in chat, Git, or build arguments. P0 needs no TMS or model credential on the host.
3. Verify HTTPS for `/`, `/healthz`, and `/readyz`. Check that the `app_metadata` document for `service: "ndr-rescue"` in `dellivery_ndr_prod` keeps the same `_id` and `initializedAt` across a host restart and that readiness recovers. These checks passed on the linked deployment. Do not expose Mongo directly or publish the metadata document.

## Enable and try P1

Set `ENABLE_EVAL_API=true`, `TENANT_KEY_ENCRYPTION_KEY`, and `FINGERPRINT_SECRET` in your private dev `.env` or the production host’s runtime secret store. Generate the two secrets separately with `openssl rand -base64 32`; keep them unchanged across restarts. Do not use `VITE_` variables. There is no global demo or model key. `EVAL_RETENTION_DAYS` defaults to 7.

Start a conversation through the exact judge POST route in [`docs/tms-and-api.md`](docs/tms-and-api.md) with the AWB and bearer from your disposable tenant. Open `/#chat=<conversation_id>` in the same app. This link is private: anyone who has it can view the timeline or reply. Only one reschedule is permitted per NDR in this slice. Send a clear day and slot (e.g. “Please try again tomorrow morning”), and use **Check status** if TMS has not confirmed the booking yet.

## Specs and evidence

- [`PLAN.md`](PLAN.md) and [`ARCHITECTURE.md`](ARCHITECTURE.md) — milestone boundaries and shipped design.
- [`docs/tms-and-api.md`](docs/tms-and-api.md) — redacted live contracts and judge API.
- [`docs/agent-policy.md`](docs/agent-policy.md), [`docs/discovery.md`](docs/discovery.md), and [`docs/test-plan.md`](docs/test-plan.md) — behavior, pilot scope, and acceptance cases.
- [`docs/build-log.md`](docs/build-log.md) and [`docs/release-and-walkthrough.md`](docs/release-and-walkthrough.md) — evidence, AI usage, and release checklist.
