# TMS and app API contracts

## Verified from sandbox root docs

Base `https://d2fx6o52qv8n2b.cloudfront.net`. Request JSON. `Authorization: Bearer <key>` except tenant creation. Never accept an arbitrary base URL from a client. Disable outbound redirects (don't forward bearer tokens). All shipment writes take `Idempotency-Key`. All requests count, including each retry. See the P0 disposable-tenant observations below; undocumented behavior is not a guarantee.

| Method/path | Request/note |
|---|---|
| `POST /v1/sandbox/tenants` | `{name}`; returns credentials for separate seeded tenant |
| `GET /v1/ndr?status=open&page=1&per_page=50` | `status` open or closed; iterate returned `next_page` until null; optional `awb` lookup |
| `GET /v1/shipments/{awb}` | Current shipment status + timeline |
| `POST /v1/shipments/{awb}/reattempt` | `{date: 'YYYY-MM-DD', slot: 'morning'|'afternoon'|'evening', note}` |
| `POST /v1/shipments/{awb}/address` | `{line1, landmark, city, pincode}` |
| `POST /v1/shipments/{awb}/payment-mode` | `{mode:'prepaid'}`; TMS initiates payment link per kickoff |
| `POST /v1/shipments/{awb}/rto` | `{reason}` |
| `POST /v1/shipments/{awb}/opt-out` | `{}` |
| `GET /v1/pincodes/{pincode}` | Serviceability; unknown/failed lookup is not a positive result |
| `POST /v1/webhooks` | `{url}`; optional / out of scope because feed polling is required anyway |
| `POST /v1/sandbox/ndr` | `{reason_code, language, customer_name}`; use only in disposable/demo tenant for smoke |

## P0 live probe — 2026-12-24, 11:47 UTC (17:17 IST)

`npm run smoke:tms -- --actions` creates its own throwaway sandbox tenant; without `--actions` it only creates the tenant and reads. AWBs for the reads came from that tenant's feed; each action used its own freshly created NDR. No shared/demo/eval keys, pilot AWBs, raw identifiers, bearer, private field values, or payment link were recorded. The snippets below are type sketches, not payload fixtures.

| Read / setup | HTTP and observed shape |
|---|---|
| Create tenant | `201` → `{tenant_id: string, api_key: string, ndr_events: number}`. |
| NDR list | `200` → `{data: Ndr[], page: number, per_page: number, total: number, next_page: number \| null}`. `per_page=1`: page 1 returned `next_page: 2`; following it returned a distinct AWB and `next_page: 3`. Open feed reported 2,000 in this tenant. |
| AWB filter | `200` with one exact AWB, `status: "open"` on the row, `total: 1`, and `next_page: null`; an absent AWB gave `data: []`, `total: 0`, and `next_page: null`. **Changed assumption:** `status=closed&awb=…` returned the same open row. Do not treat the query status as proof of eligibility; inspect the row status. `status` was absent from the sampled unfiltered list rows. |
| NDR record / create fresh NDR | `POST /v1/sandbox/ndr` → `201`, record directly at top level. List/fresh records observed fields `ndr_id`, `awb`, `brand`, `reason_code`, `courier_remark`, `attempt_no`, `attempted_at`, `payment_mode`, `cod_amount`, `customer: {name, phone, preferred_language}`, `address: {line1, city, pincode}`, and `items: [{sku, name, qty}]`. Language was null on sampled seed rows and a string on fresh records. |
| Shipment lookup | `200` → `{awb, brand, status, payment_mode, cod_amount, address, next_attempt, opted_out, timeline: [{at, event, detail}], payment_link?}`. `next_attempt` was null initially, or `{date, slot}` after reattempt. `opted_out` is boolean. Initial `status` was `NDR`, with a `DELIVERY_FAILED` event. Treat `detail` as private text. |
| Pincode | `200` → `{pincode: string, valid: boolean, serviceable: boolean}`. Observed `valid: true` with both `serviceable: false` and `serviceable: true`. In particular a synthetic all-zero input was not serviceable despite `valid: true`; require positive serviceability, not just HTTP 200 or `valid`. |

Action successes below returned `200` with the common envelope `{awb, status, next_attempt, address, payment_mode, payment_link, opted_out}`. Shipment GET supplied readback; no private values are shown.

| Action | Observed write and readback |
|---|---|
| Reattempt | `REATTEMPT_SCHEDULED` with `next_attempt: {date, slot}` in write and readback; timeline contained `REATTEMPT_SCHEDULED`. Explicit replay with the same body and key returned the same status and JSON serialization. This does not establish behavior for a changed payload or a lost response. |
| Address | With positive serviceability, readback included `address.landmark` and `ADDRESS_UPDATED`. `status` stayed `NDR`, `next_attempt` stayed null, and the AWB row stayed open. Address update did not schedule another attempt. An earlier disposable pass with an unserviceable sample got `422`; error body not retained. |
| Prepaid | Returned a non-null string `payment_link`, also present on shipment readback; shipment remained `NDR`. This is not proof of payment or link delivery. |
| RTO | Returned the common envelope; shipment status changed from the initial NDR state reported for fresh test shipments and its timeline had a second entry. Exact RTO enum was not retained by the shape redactor; do not assume physical return. |
| Opt-out | Returned and read back `opted_out: true`; shipment remained `NDR`. Cross-shipment or customer-wide behavior was not probed. |

Still unknown: duplicate-AWB ordering; full enum/nullability, paging under concurrent updates, auth error payloads, hosted rate-window behavior, changed-body idempotency, and production delivery/payment semantics. One earlier prepaid readback returned `500` and succeeded on a bounded retry. Do not probe rate limits by hammering the hosted API. Lost responses and 429s belong in controlled tests.

## P2 sandbox verification

For new disposable shipments, independent `GET /v1/shipments/{awb}` produced these redacted effects after the app accepted the response. Counts below are smoke assertions, not extra fields in the API.

| Flow | Observed readback |
|---|---|
| Address | Positive serviceability required; unserviceable input produced no write. All four corrected values matched the requested body; `status: NDR`, `next_attempt: null`; one `ADDRESS_UPDATED` entry. |
| Prepaid | `status: NDR`, `payment_mode: PREPAID_PENDING`, non-null `payment_link`, one `PAYMENT_LINK_SENT` entry. Link value was not captured; payment not completed or confirmed. |
| RTO | `status: RTO_CONFIRMED`, one `RTO_CONFIRMED` entry. This confirms acceptance of a return, not physical shipment arrival. |
| STOP | `status: NDR`, `opted_out: true`, one `CUSTOMER_OPTED_OUT` entry. Immediate local STOP ack came before reconciliation and later inbound received zero messages. |

## App health and static endpoints

- `GET /healthz` → `200 {"status":"ok"}` (no DB call).
- `GET /readyz` → `200 {"status":"ready"}` after Mongo initialization and a successful ping, otherwise `503 {"status":"not_ready"}`. Both endpoints are non-cacheable and do not expose dependency details.
- `GET /` serves the React build; `/ops` serves the ops sign-in/inbox UI. Eval and capability chat routes are registered only when `ENABLE_EVAL_API=true`. Ops routes also require an explicitly configured demo tenant, verifier, and origin.

## Reliability contract

1. One TMS client per app, injected base URL/fetch/clock only in tests. Key its fair limiter by opaque HMAC fingerprint (never log raw key); schedule no more than 28 outbound starts in any rolling 60 seconds/key, including all retries, reads, writes, pincode and polls. Reserve priority for turn/STOP writes over polling; limit concurrency and bound queued wait. Support `Retry-After` seconds or HTTP date as a minimum delay; use capped exponential jitter otherwise. Retry network/timeouts, `429` and transient `5xx` within request/background budget, never blindly retry permanent `4xx`. Time out each HTTP attempt and stop before ingress timeout; surface pending/failed distinctly. Start with one long-lived service process; on restart persist official limiter start times or use an explicit safe cold-start throttle if a recent per-key window can't be reconstructed. Do not scale workers until throttling is shared across them.
2. New approved mutation → persist command before calling TMS. Unique logical `operationId` tied to conversation, effect type and proposal version (or to customer/shipment for STOP); store canonical frozen body and generated idempotency header. Same command = exact same method/path/body/header across every retry/restart/reconciliation. Even a duplicate inbound message must not schedule a second logical action. Use a bounded lease/claim and DB compare-and-set, not an in-memory sent flag. If success is known, never send the command again. For address + a separately requested slot, use independent linked commands, never one key across writes; show remaining pending effects correctly.
3. Lost/ambiguous response → command `unknown`, not `failed` or success. Replay with same key when safe or reconcile with a narrowly matching shipment timeline (action, fields and causal evidence; just seeing an old matching status is not enough). Persist the committed result and visible timeline atomically with dedupe. If no definitive answer, surface unknown to ops; never generate a replacement idempotency key just to retry. Terminal 4xx → record safe failure code, refresh state on conflicts; don't silently edit payloads. If customer corrects data after a terminal rejection, a fresh confirmed proposal is a new logical command. Once `in_flight/unknown`, block superseding writes that could duplicate/conflict until reconciled.
4. Poll `open` for dedicated `TMS_DEMO_API_KEY` only. Traverse `next_page`, detect loops, persist progress, periodically restart at page 1 to recover from moving open/closed rows; treat a page number as a hint, not a complete high-water mark. Dedupe with unique `(tenantId, ndrId)`. Bound per-tick work and enrollment, expose backlog/lag, preserve foreground capacity. Polling discovers data; only enroll explicit demo cohort. The eval start path reads the exact AWB with the supplied key independently of polling or demo limits.

## Exact judge endpoints (no UI session or extra auth when enabled)

- `POST /api/eval/conversations` with `{ "awb": "…", "tms_api_key": "…" }`: validate shape/limits; read NDR from TMS using supplied key, not fixture lookup or demo key. Return HTTP 200 `{ "conversation_id": "<opaque high-entropy id>", "messages": [{ "text": "…" }] }`. Concurrent/repeated starts for same active NDR reuse session/opening; ensure this doesn't re-enqueue contact/reminder. If necessary on a restart/repeated start after close, scope any saved result lookup to verified tenant and latest NDR; do not reopen an opted-out case. Missing NDR → 404, invalid payload → 400, TMS auth failure → 401/403 without leaking upstream data. When more than one eligible row exists for AWB, select latest usable NDR deterministically based on sandbox fields.
- `POST /api/eval/conversations/{id}/messages` with `{ "text": "…" }`: process one turn and await the command result if this turn authorizes TMS write. HTTP 200 `{ "messages": [{ "text": "…" }] }`; empty list is valid on suppressed conversations. Return only replies for this turn, no extra wrapper. Do not instantly enqueue and return an optimistic success. If synchronous work budget is exhausted, return a truthful localized pending reply, durable recoverable action state and timeline (don't fabricate success; make this path observable in tests). Record rate limiting, not raw key/text. Normal flake recovery must finish inside judge request time.
- `ENABLE_EVAL_API=false` → routes 404. On deploy set exactly `true`. Random IDs are capabilities; validate shape/rate-limit/body limits, avoid logging URLs, never list these sessions in public ops, apply a documented retention policy. Store tenant credentials encrypted server-side (AES-256-GCM via Node crypto with random nonce, authenticated tenant context, secret from environment), use fingerprint for isolation. Never return TMS keys. Keep `GET /healthz` non-sensitive; `/readyz` reports dependency health generically.

### Implementation boundary through P2

- Reason-specific starts cover `CUSTOMER_NOT_REACHABLE`, `FUTURE_DELIVERY_REQUESTED`, `ADDRESS_ISSUE`, `COD_NOT_READY`, and `CUSTOMER_REFUSED`; other reasons use a generic opening. Uses the returned AWB row status and checks `status: NDR` and `opted_out: false` before a new opening. Repeated starts reuse the saved case; suppressed or handed-off cases do not return an opening. The judge route never uses a global/demo key, and rejects the configured dedicated demo key and demo IDs.
- Caps body size at 4 KiB, text at 600 characters, and TMS bearer at 1024 visible ASCII characters. GET reads and writes use short attempt deadlines; optional retry waits fit within the synchronous budget. An unconfirmed request can return pending; the worker will only replay the original body/key while its bounded recovery window allows. Permanent first-attempt rejections are distinct from ambiguous outcomes. Later or different messages do not supersede a pending command. P2 allows a confirmed new address command after a definitive address rejection, or a separately authorized reattempt after a committed address change. STOP atomically suppresses, creates a separate opt-out command, and only acknowledges once; no model is invoked.
- A reattempt is committed only when the response parses as the same AWB with `REATTEMPT_SCHEDULED` and the exact requested date and slot; a malformed/mismatched success is ambiguous. The live disposable smoke verifies that confirmation and the app timeline agree with an independent shipment GET and a `REATTEMPT_SCHEDULED` TMS timeline entry. The fake-TMS crash test covers commit-then-drop; it does not claim the live sandbox fault was observed.

## First-party routes (not judge contracts)

- `GET /api/chat/:id` returns a safe transcript, projected shipment timeline and status (`awaiting_slot`, `pending`, `rejected`, `booked`, `resolved`, `stopped`, `needs_ops`, `closed`). `POST /api/chat/:id/messages` uses the same turn handler as judge replies. Both are keyless capability routes gated by `ENABLE_EVAL_API`; no AWB, credentials, upstream error bodies, or internal command IDs are exposed. A customer opens `/#chat=<conversation_id>`; treat the link as a secret.
- `POST /api/ops/login` accepts `{email,password}` and sets a scoped session cookie; `POST /api/ops/logout` invalidates it. `GET /api/ops/conversations` returns paginated `rows`, `total`, filter options and aggregate `metrics`; query filters are `status`, `reason`, `brand`, `lang`, `age`, `window`, `page`. Metrics use `brand` and `window` only. `GET /api/ops/conversations/:id` projects transcripts, notes, timeline, and safe command status. `POST /api/ops/conversations/:id/{takeover,release,messages,resolve,notes}` requires the latest `{version}` (plus `{text}` for messages/notes); conflicts return `409`. The server checks exact Origin on cookie mutations and limits the workspace to its configured synthetic demo tenant; evaluator IDs return `404`.
