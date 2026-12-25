# Architecture

## Shipped at P0

- P0 shipped the React/Vite landing page. Browser requests are relative; Vite proxies health/API in development and Express serves the built assets in production.
- `server/` runs erasable TypeScript directly on Node 24. Express exposes liveness independent of storage and readiness backed by Mongo. Zod checks server configuration; `shared/` exports the readiness schema consumed by the browser.
- One official Mongo driver client per process, using Atlas SRV. `NODE_ENV` selects `dellivery_ndr_dev`, `dellivery_ndr_test`, or `dellivery_ndr_prod`. Dev and test may share a credential scoped to those two databases; production uses a separate scoped user. Startup creates `app_metadata.unique_service` and upserts one `ndr-rescue` record with a stable `_id`, `initializedAt`, and `schemaVersion`. The majority-acknowledged record is a persistence check, not a record of any shipment. Initialization failure stops the process; runtime ping failure returns 503 and can recover. Shutdown closes HTTP and the driver.
- `scripts/tms-probe.ts` is offline from the web service: it calls the live sandbox through `server/src/tms.ts`, creates a new disposable tenant, and logs redacted shapes only. The probe's serial rolling request cap is not the future app's durable scheduler, and the probe does not supply a demo tenant to the server.
- A multi-stage Docker build ships only the SPA and app server, with no local `.env` in the build context and no MongoDB container. The credential-free Docker smoke checks the image assets and startup configuration guard. Live integration passed against the dedicated Atlas test database. Public Render HTTPS readiness passed, and the entrant verified production Atlas startup marker persistence across a Render restart.

## P1 (deployed on Render)

1. `eval-routes.ts` validates/rate-limits capability routes and exposes the exact judge contracts only when enabled. `eval-tms.ts` reads the caller's AWB, checks returned row status, and validates shipment eligibility. HMAC scopes the credential; AES-GCM binds it to the scope and conversation ID. Neither raw TMS bodies nor raw customer text are stored.
2. `reschedule.ts` accepts a small English grammar with an explicit day and slot, resolves dates in IST, and rejects Sunday or dates outside today through +3. The browser uses a fragment link to read the opening, post a reply, and view a projected timeline without handling the bearer.
3. `eval-service.ts` embeds one command, a bounded transcript, and the timeline in a Mongo `eval_conversations` document. Unique scope/case hash deduplicates starts; conditional majority writes stage the immutable body and key, fence competing dispatchers with a lease, and atomically commit the state, confirmation, and timeline event. TMS I/O runs outside Mongo. Recovery reuses the same key/body after timeouts and process restarts; unresolved commands park without success or a superseding booking.
4. `tms.ts` reserves each outbound start in Mongo before transmission, with a rolling per-key cap of 28/min and a persisted Retry-After block. Local concurrency reserves capacity for writes; there is no background feed polling. The runtime runs one non-overlapping recovery timer. Keep the service single-instance and secrets stable; key rotation/recovery of credentials under an old key is not implemented.
5. Eval views expire after seven days by default. The recovery loop scrubs expired credentials, AWBs, commands, transcript and timeline; an opaque tombstone keeps the case uniqueness constraint. Commands automatically retry for at most 30 minutes and five claims, then need operator investigation (no ops UI in P1).

## P2 additions (deployed on Render)

- `policy.ts` selects one of four deterministic language packs and yields an action, a proposal, or a template. It never calls a model. Address drafts are retained privately so corrections can replace just the pincode; the TMS adapter requires `valid && serviceable`. Each accepted mutation is checked against its observed response contract before emitting success, and payment links are never surfaced. An addressed case can later authorize a separate reattempt with its own ledger key.
- The embedded ledger has a separate opt-out command. A Mongo transaction on a tenant/customer HMAC guard serializes STOP, stage, messages, reminders, and the internal human-send boundary across known sibling shipments. STOP latches before TMS I/O, cancels queued work, and records one local acknowledgment. A flight already started is not undone; its later result never bypasses suppression. Phones are normalized for identity only; when unavailable/unrecognized, the guard falls back to the AWB. Legacy P1 rows without an identity use that fallback.
- A job timestamp in the conversation gives one reminder at 30 minutes, then a durable `needs_ops` handoff 60 minutes after that reminder. A stale reminder goes straight to handoff. The worker uses compare-and-set and will not send after STOP, reply, or closure. The handoff is internal only; `humanReply` is an internal policy boundary, not a public route. There is no external messaging adapter or ops inbox.
- `demo-poll.ts` reads only the dedicated environment key, shares the central TMS limiter, persists the next page after processing, and caps enrollment to explicitly allowlisted synthetic AWBs. One process runs one poll tick at a time. Demo and eval use separate tenant scopes, and the judge route cannot open or use demo cases. An opaque suppression guard survives transcript expiry.

## P3 additions

- `ops-auth.ts` checks a salted scrypt verifier, creates expiring random-token sessions in Atlas (only token digests stored), and emits HTTP-only, SameSite Strict cookies. Render cookies are Secure. `ops-routes.ts` requires the exact `APP_ORIGIN` on mutations, bounds login attempts and body sizes, and never reads or exposes evaluator rows. No ops credential is sent in a provider prompt or shipped to the browser bundle.
- The authenticated inbox uses a capped demo-tenant projection, filters status/reason/brand/language/age, and returns ten rows per page. The detail displays private transcript and notes, projected timeline, attempt count, and pending/committed/failed status; no bearer, AWB, phone, frozen payload, payment URL, or idempotency key. Notes are invisible to customers. Case capabilities remain private links.
- Ownership is independent of workflow status. Takeover uses the customer guard and case version to remove reminders/proposals and cancel only a queued command. The dispatcher checks ownership before TMS I/O; a write already in flight can still finalize with its existing lease, but no autonomous confirmation is sent under human ownership. Release does not recreate reminders or clear suppression. Stale versions are rejected; STOP and human replies share the same transactional guard.
- Metrics use unique, retained demo NDR cases filtered by brand and opening period; other filters only change the inbox. Durable opening/first-resolution timestamps and history determine contacted, resolved (including explicit human resolution), rescued, and median. Recovery commands count at most once per case and are not delivered shipments.

## P4 release-candidate policy and offline replay

Natural-language suggestions stage dated proposals; only a clear instruction or a later affirmative bound to that proposal authorizes a write. Corrections preserve literal address fields and may use the known NDR city if the customer did not supply a replacement. A malformed PIN is refused locally; a six-digit PIN still needs positive TMS validation. STOP recognizes direct no-contact phrasing, while a quoted or negated mention does not latch suppression.

The private pilot runner injects a fake TMS and fixed business clock into the production conversation service, but uses the real Atlas test aggregate and command ledger. Fixture IDs are replaced with run-scoped synthetic shipment/key identifiers; raw turns are never logged. A fixed stratified split separates development diagnostics from the held-out result. The runner cleans up its temporary Atlas test records; it does not mutate the production demo or open a live TMS connection.

## Target design

The diagram and separate-collection table below describe the broader architecture. P3 still embeds the conversation, command, transcript, and timeline in one Mongo document.

```mermaid
flowchart LR
  UI[React Vite web: chat and ops] --> API[Express / same origin]
  Judge[Judge eval hooks] --> API
  API --> Domain[Conversation state machine + policy]
  Domain --> DB[(MongoDB Atlas)]
  Domain -. privacy-filtered classification .-> LLM[Optional provider]
  Domain --> Ledger[Durable action commands]
  Timer[Single process: poll / reminders / reconcile] --> Domain
  Timer --> Client[Per-key limited TMS client]
  Ledger --> Client --> TMS[Hosted sandbox]
  Ledger --> DB
  API --> DB
```

Sources of truth: TMS for shipment state and accepted mutations; Mongo for dialogue state, commands, suppression and locally observed timeline. Do not call TMS inside a Mongo transaction. Transactionally claim or stage in DB → perform network I/O → transactionally finalize committed action/version/audit. If a process dies between network commit and DB finalization, same-key replay bridges the gap. Use the dedicated Atlas test database for future integration tests of transaction/CAS semantics. A timeline is local observed history, not a substitute for TMS readback.

## Data model and indexes

| Collection | Data / key constraints |
|---|---|
| `tenants` | Opaque ID, unique credential fingerprint, encrypted key + nonce/tag/version for evaluator tenants; demo credential from env. Access/cleanup scoped; no raw secrets in events. Retention of eval credentials must cover pending command reconciliation; alert on expiry before unresolved work is discarded. |
| `conversations` | Unique `(tenantId, ndrId)`; AWB for TMS mapping; reason/brand/language; customer pseudonym if safe; status `active`, `needs_ops`, `resolved`, `closed`, `opted_out`; separate owner `bot`/`human`; version and bounded lease; optional current proposal; outcome, lifecycle timestamps and reminder fields. Index tenant/filter + `updatedAt`, due-time sparse/partial index; use stable pagination. |
| `messages` | `conversationId`, sequence, direction, author kind, template/type, private text, timestamps. Unique `(conversationId, seq)` and logical opening/reminder/STOP-ack keys. Do not store customer text in events/logs; expose only to authorized viewers. |
| `commands` | Unique `(tenantId, operationId)`; conversation reference, action and frozen payload, header, `queued/in_flight/unknown/committed/rejected/canceled`, next retry and lease, attempts, safe result, optional cost. Index retry due; protect body fields in storage and API projection. |
| `events` | Append-only timeline per shipment (tenant + AWB or internal shipment ID), ordered by stable sequence; include NDR ID and conversation ID, dedupe key, safe transition metadata. Private transcript referenced, not duplicated. |
| `suppressions` | Unique `(tenantId, customerScope)`; use HMAC of canonical identifiers if present, scoped by tenant, otherwise shipment fallback. Do not expire while tenant still sends, even if private transcripts expire. |
| `poll_checkpoints`, `sessions` | Per-tenant feed progress and auth sessions; TTL for sessions. For limiter history, persist short-lived outbound-start records if needed to preserve rolling windows over restart. |

## Concurrency, isolation and operability

Serial processing per conversation with persistent version/lease, idempotent logical commands, single process job loops with bounded parallelism across conversations. No overlapping cron ticks. Test stale lease recovery and stale human/bot turns. Before dispatch recheck conversation ownership/version and suppression; once I/O starts, don't claim it was canceled. Customer/provider/eval contracts and ops projections should use separate DTOs. Operator inbox is demo-tenant only in public deployment. Keep viewer and mutation capabilities separate; demo testers never see judges' transcripts or credentials. Never place live secrets in test-login instructions. If public demo login is allowed, scope it to synthetic data and limit destructive changes; guard credential guessing and protect cross-origin cookie writes.

Timeline includes ingest, opening, customer/agent messages by reference, detected intent/proposal, validation/rejection, write queued/attempt/retry/unknown/commit/reject, reminder, takeover/release, handoff, opts out and closure. Show exact date/slot and safe metadata in ops as authorized, plus attempts and correlation IDs. Implement server-side projections, input validation, explicit rate/body limits, redacted structured logs, graceful shutdown and startup index creation. Maintain privacy cleanup and run a secret scan before publish.

## Metric definitions (demo cohort, filter by brand/time)

- **Contacted** = unique eligible NDR cases with persisted outbound opening; label “chat initiated,” not “message delivered.” Also show reply rate if easy.
- **Resolved** = unique contacted cases with a committed business outcome or explicit human resolution (break out RTO and human; opt-out, unanswered handoff and abuse closure tracked separately). Don't count failed/pending writes. Median time to resolve = `resolvedAt − firstContactAt`, resolved cohort only; show count and pending aging.
- **Rescued %** = unique contacted cases with committed recovery (`reattempt`, `address_update` or `prepaid`) / contacted, counted once per NDR even if more than one write; label “TMS recovery actions,” not “delivered.” Zero denominator shows em dash. Re-attempt success / RTO tracked separately only with credible downstream TMS data.
- **₹ cost per rescue** = measured variable inference + channel costs for the entire selected cohort / unique committed rescues; include model calls that didn't rescue, parameterize provider price and FX, expose breakdown and exclusions (staff/hosting, unless included deliberately). Do not count avoided RTO as actual revenue or label unknown cost as zero. Template-only web chat may genuinely have zero tracked variable provider cost.

## Trade-offs

Polling + capped cohort recovers missed webhook events without building extra ingress, but limits how fast 2,000 full events can be processed with 30 req/min and competing writes. One deployable and Mongo-backed jobs reduce integration/time overhead, but are not horizontal scaling or HA. Template-driven replies and local data entry minimize privacy/false promises; optional structured inference improves ambiguous intent without giving a model write authority. Web chat demonstrates contact initiation and customer experience without external channel delivery/consent claims.
