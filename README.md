# Dellivery NDR Rescue

**Status:** P0 skeleton runs locally and the disposable TMS contract probe is complete. No public deployment or judge login exists. Chat, the agent, and ops workflows are not implemented yet.

## Run locally

Use Node **24.18.0** and npm 11. `mongodb` is the latest stable official npm driver at scaffold time (`8.0.0`); local/CI MongoDB uses the `mongo:latest` server image (verified as `9.0.9`). Use Atlas or a private local MongoDB replica set. For a fresh local set:

```sh
docker run -d --name ndr-local-db -p 127.0.0.1:27017:27017 mongo:latest --replSet rs0 --bind_ip_all
# Once mongosh can connect:
docker exec ndr-local-db mongosh --quiet --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27017"}]})'
```

Copy `.env.example` to ignored `.env` and set `MONGODB_URI=mongodb://127.0.0.1:27017/?directConnection=true` for that local replica set, or use a private Atlas URI. Then run:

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
bash scripts/smoke-docker.sh  # clean image build, isolated Mongo integration, outage/recovery and restart
npm run smoke:tms             # live; creates a disposable sandbox tenant, then reads
npm run smoke:tms -- --actions # also creates fresh NDRs and writes in that throwaway tenant only
```

Use `npm run test:integration` separately with `MONGODB_TEST_URI` pointing to a **disposable loopback replica set**. Hosted CI runs the local checks and Docker smoke; it does not contact the TMS or use private fixtures. `PILOT_DATA_DIR=/path/to/private/extract npm run eval:pilot` validates and counts the 300 conversation fixtures without invoking an agent, contacting the TMS or logging row values. Keep the [pilot pack](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip) outside Git or under ignored `data/pilot/`.

## Deploy the skeleton (owner approval required)

1. Owner: approve an always-on Docker web service and its cost. Use the root `Dockerfile`, one instance, platform-provided `PORT` (or `3000`), and `/readyz` as the health check. Terminate HTTPS at the host; use the host-provided HTTPS URL.
2. Owner: provision MongoDB Atlas, create a database user with `readWrite` on a dedicated database (e.g. `dellivery_ndr`), and allow the host's outbound network in Atlas. Configure `MONGODB_URI` in the host secret store, `MONGODB_DB` to match the role, and `NODE_ENV=production`. Do not paste the URI in chat, Git, or build arguments. P0 needs no TMS or model credential on the host.
3. Verify public HTTPS for `/`, `/healthz`, and `/readyz`. Check that the `app_metadata` document for `service: "ndr-rescue"` keeps the same `_id` and `initializedAt` across a host restart and that readiness recovers. Do not expose Mongo directly or publish the metadata document. This step is still pending.

## Specs and evidence

- [`PLAN.md`](PLAN.md) and [`ARCHITECTURE.md`](ARCHITECTURE.md) — milestone boundaries and shipped design.
- [`docs/tms-and-api.md`](docs/tms-and-api.md) — redacted live contracts and future judge API.
- [`docs/agent-policy.md`](docs/agent-policy.md), [`docs/discovery.md`](docs/discovery.md), and [`docs/test-plan.md`](docs/test-plan.md) — behavior, pilot scope, and acceptance cases.
- [`docs/build-log.md`](docs/build-log.md) and [`docs/release-and-walkthrough.md`](docs/release-and-walkthrough.md) — evidence, AI usage, and release checklist.
