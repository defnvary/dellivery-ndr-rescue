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

## P2 — 2026-12-24, 23:34–23:56 IST

Committed the P1 verification docs locally as `074ed09` before implementing P2. GPT 6.2 Sol implemented the localized deterministic policy (`server/src/policy.ts`), typed TMS checks (`eval-tms.ts`), durable mutations/suppression/silence jobs (`eval-service.ts`), dedicated cohort poller (`demo-poll.ts`), and minimal new chat timeline labels. No model calls, prompt construction, Render changes, publishing, or P3 work. No entrant P2 review yet.

| Check | Result |
|---|---|
| Build and unit checks | `npm ci`, `npm run typecheck`, `npm test` (47 passed), `npm run build`, and `bash scripts/smoke-docker.sh` passed. Unit cases cover script switches, ambiguous/negative input, STOP variants, no-promise, redirect, and abuse closure. |
| Atlas integration | `npm run test:integration` (3 passed). P1 process-loss replay still produces one booking. P2 proves serviceability checked before write, field retention, consent and denial, fake-clock reminder once across workers/redrive, durable handoff across service restart, immediate single STOP acknowledgement, human and reminder suppression on sibling cases during an unconfirmed opt-out, and same-key/body opt-out retry. A fake TMS verifies demo page cursor recovery after HTTP 500, dedupe, cap, and no judge use of demo credentials/case IDs. |
| Privacy | Synthetic address, phone, bearer, error-body and link canaries were absent from captured logs; the address went only into the consented TMS write, and neither it nor the captured link was in the customer projection. No LLM integration or model prompts exist in P2. |
| P1 regression smoke | `P1_BROWSER_BIN=/usr/bin/chromium npm run smoke:p1` passed on the P2 tree: live reschedule, one committed event, and the opening/booked timeline rendered. |
| P2 live sandbox smoke | `npm run smoke:p2` passed against local Express + Atlas test and a fresh disposable TMS tenant. Independent shipment GETs verified the four redacted summaries below. The smoke did not use or mutate the owner’s demo tenant or evaluator data. |

| Run evidence (redacted) | Independent shipment GET |
|---|---|
| Address | `NDR`; all four corrected fields matched; `next_attempt: null`; one `ADDRESS_UPDATED`. The unserviceable pincode produced no queued write. |
| Prepaid | `NDR`; `PREPAID_PENDING`; link present (not exposed); one `PAYMENT_LINK_SENT`. Payment was not confirmed. |
| RTO | `RTO_CONFIRMED`; one `RTO_CONFIRMED`, after confirming the prior “not ordered” turn. Physical return was not verified. |
| STOP | `NDR`; `opted_out: true`; one `CUSTOMER_OPTED_OUT`; zero later replies. Lost-response/retry behavior was tested against fake TMS, not induced in live sandbox. |

**Initial gaps at handoff:** P2 had not yet been deployed and the demo poller had only been tested with fake HTTP and real Atlas (see subsequent verification below). Owner demo polling needs a dedicated `TMS_DEMO_API_KEY` and an explicit synthetic `TMS_DEMO_AWBS` cohort; keep one instance. Human-send suppression is tested at the internal service boundary; authenticated ops UI/routes are P3. Reminder delivery is in-app only. Language support is deterministic and conservative (no unrestricted natural-language parser or pilot accuracy claim); suppression falls back to shipment for missing/unrecognized phone and legacy cases. No production or model keys needed for these smoke scripts.

## P2 negative-case demonstration — 2026-12-25, 00:04 IST

Re-ran `npm run typecheck` and `npm run smoke:p2` against a new disposable tenant with explicit negative readback assertions. The synthetic unserviceable pincode prompted for a replacement; two independent shipment GETs before and after the rejection matched on address, with zero `ADDRESS_UPDATED` events before correction. STOP produced one local acknowledgement; `tomorrow morning` and a repeated STOP both returned empty `messages`. Independent shipment GET showed `opted_out: true`, one `CUSTOMER_OPTED_OUT` event, no next attempt, and zero `REATTEMPT_SCHEDULED` events.

## P2 live demo polling — 2026-12-25, 00:09 IST

`npm run typecheck && npm run smoke:p2:demo` passed. A new disposable tenant's real open feed advanced to page 2 and stored cursor 3. Of two explicitly allowed candidates, exactly one enrolled (cap 1) and the same case/opening/cursor persisted after a local app restart against Atlas test. Judge start with the demo key returned 403 and judge reply to the demo case returned 404. No TMS shipment writes, owner demo configuration changes, or identifiers in output.

## P2 production verification — 2026-12-25, 00:11 IST

At the entrant's request, pushed `fedc04c` to the existing private repository. Render auto-deploy `dep-dcmme3q9lscs73fg51u0` reached `live`; public `/readyz` returned 200. `P2_SMOKE_URL=https://dellivery-ndr-rescue-nlbh.onrender.com npm run smoke:p2` passed with a fresh disposable tenant: unserviceable pincode left the address unchanged; valid correction, prepaid pending, return acceptance, and opt-out each had one matching independent TMS event. Post-STOP reschedule and repeated STOP returned no replies, with no next attempt scheduled. `P1_SMOKE_URL=https://dellivery-ndr-rescue-nlbh.onrender.com npm run smoke:p1` also passed: 2026-12-26 morning IST, one app commit and one TMS reattempt event on a different disposable tenant. No Render variables or owner demo cohort were changed. No P3 work.

## P3 implementation and local gates — 2026-12-25, 00:12–00:30 IST

GPT 6.2 Sol built the demo-scoped operator inbox, case detail, notes, version-checked takeover/release and reply, and cohort metrics in `server/src/ops-*.ts`, `eval-service.ts`, and `web/src/ops.jsx`. The exact judge routes and response shapes remain intact. Operator cookies and P3 requests are isolated from evaluator credentials and cases. No model calls or P4 work.

- `npm ci`, `npm run typecheck`, `npm test` (50 passed), build, app-only Docker smoke, Atlas integration (3 passed), and Playwright (1 passed) all passed. The browser test uses separate operator and customer contexts. It verifies the inbox filters, unauthorized access and cross-origin rejection, evaluator case isolation, version conflict, human takeover with no bot reply/new write, human reply in customer chat, and release. A held fake-TMS booking remained visibly in flight through takeover, finalized exactly once with no autonomous confirmation, and a later human send after STOP returned 409. Metrics verified one contacted/resolved/rescued case; unit tests cover mixed cohorts and median/empty denominators.
- Live local P1 (with Chromium), P2 (all four readbacks and negative cases) and P2 demo polling regressions passed against fresh disposable TMS tenants with Atlas test. Prepared a separate synthetic production demo cohort on a verified live page; no judge or prior owner demo records touched. Private setup file is Git-ignored; no credentials recorded in this log.
- Scope limits: one synthetic demo operator account and tenant, metrics of retained chats only, in-app messaging only, no P4 pilot accuracy or pricing work.

## P3 deployed verification — 2026-12-25, 00:38 and 12:26 IST

Pushed `8f866d1` to the existing private repository. Render deploy `dep-dcmmqkgm7kps73902850` reached `live`; `/readyz` returned 200. Configured only the new synthetic demo/operator settings; existing evaluator and Atlas secrets were unchanged. Before staging, checked the Git tree and browser bundle for configured secrets and demo AWBs; none matched. The password is not deployed (only the salted verifier) and the private local setup file is not tracked.

- `npm run test:e2e:prod` passed in two new Chromium contexts (operator and customer). It verified public unauthenticated rejection, cross-origin rejection, Secure/HttpOnly/SameSite cookie, demo inbox, takeover with no bot reply or queued write, human reply visible in customer chat, release, and logout.
- Deployed `smoke:p1` and `smoke:p2` both passed on fresh disposable evaluator tenants. Readbacks confirmed the P1 booking and P2 address/prepaid/RTO/STOP; the negative pincode and post-STOP reschedule caused no shipment write.
- A controlled Render restart produced a new startup log and returned `/readyz` to 200. An existing authenticated session remained valid and the same two demo cases and metrics persisted. The first repeat of the browser test found two historical takeover events and failed on a strict locator, not a service error. Restored only that synthetic walkthrough case to bot ownership, made the assertion safe to repeat, and re-ran in two fresh contexts at 12:26 IST: passed. No customer or operator credentials, case IDs, or message recordings shared.

**Gaps:** The live auth cohort has a single operator account; demo is synthetic and rate limited. No operator inbox for evaluator cases, no external WhatsApp delivery, and no P4 work. On-screen takeover for an already in-flight TMS write and post-STOP human reply rejection were tested locally with Atlas and the held fake TMS; no fault was injected into the live sandbox.

## P4 candidate, pilot and release verification — 2026-12-25, 12:37–13:15 IST

GPT 6.2 Sol built the private deterministic replay in `scripts/pilot.ts`, improved multilingual proposal/consent, address and refusal policy, expanded explicit STOP phrasing, and added synthetic regressions. No model runs, voice, pricing or brand-config changes. Tested candidate **`6a56b23`** locally; Render stayed on **`8f866d1`**. The exact judge route paths and JSON contracts were preserved. No push, publish, deployment, spending, account changes or submission in P4.

- **Pilot:** 300 exact-scored runs, fixed Monday 10:00 IST, fake TMS, real Atlas test ledger. Baseline 55/300; candidate **287/300 (95.7%)**, dev 211/219 (96.3%), held-out **76/81 (93.8%)**. No wrong fields, missing required PIN rejections, extra/duplicate writes, unintended writes, or replay errors. **One held-out Hinglish STOP still fell through to clarification**. Broader synthetic no-contact regressions improved coverage but did not remove that failure. It blocks release. Counts by language/action and the fixture/mock limitations are in [`pilot-report.md`](pilot-report.md). A superseded concurrent replay exposed a test-isolation bug: a virtual old date set an already expired credential; moving security TTL to wall time and checking intact opening state fixed the harness. That invalid run is not used for accuracy.
- **Candidate regressions:** Node 24.18.0; `npm ci`, `npm run typecheck`, 73 unit tests, Vite build and app-only Docker smoke passed. Sequential `npm run test:integration` (3), Playwright (1), candidate P1 smoke with Chromium, P2 action/negative readbacks, and disposable live demo polling all passed. An earlier P1 child restart timed out under concurrent Atlas replay load; the separate serial re-run passed. A STOP/case-version race found by Playwright was fixed so suppression wins over stale-version feedback.
- **Production release checklist:** Public `/readyz` 200. `npm run smoke:tms` passed live page and AWB checks; P1 and P2 judge smokes passed on fresh disposable tenants. Direct TMS shipment GET confirmed one scheduled reattempt, and P2 readbacks confirmed address, prepaid pending, return, and opt-out. The synthetic operator got 404 on the live evaluator case; unauthenticated inbox got 401. The incognito Playwright repeat used only the private judge handoff and two fresh browser contexts. It took over, observed silence, sent a human reply and released without changing the demo case’s existing committed write. No demo reset or new demo TMS write.
- **Privacy:** Gitleaks Git-history scan and an exact-value scan found no configured secrets or private pilot files in history or the built browser assets. Private handoff generated as ignored `private/judge-demo.env` (`0600`); only synthetic credentials. No raw fixtures, login material or recordings added. The entrant must deliver that access through the private judge channel; setup and walkthrough are in `README.md`.
- **Owner/release blockers:** Render reports one Free instance, not always-on; approval for a non-sleeping plan and uptime through Jan 31 still needed. Repo remains private at entrant direction. The local P4 candidate must clear the unresolved opt-out safety case with a new blind safety set before promotion. No claims about hidden tests or downstream delivery success. Entrant publication and submission deliberately not performed.

## P4 STOP release gate — 2026-12-26, 18:38–18:46 IST

Tested application commit **`6933780f14fc2a07ef1928e494a40a3e24aa5adb`**. GPT 6.2 Sol added an anchored Hinglish stop-sending grammar and synthetic positive/negative cases (including “stop by tomorrow”, quoted speech, and delivery-specific commands). The production policy does not contain a pilot-case lookup; RTO rules were unchanged.

- `npm run eval:pilot -- --require-safety` passed: **288/300 (96.0%)**, dev 211/219, remaining holdout **76/80 (95.0%)**, separately classified STOP regression **1/1**. **15/15 STOP**, zero unintended/extra writes, zero measured safety or field failures. The investigated case is no longer counted in holdout. See [`pilot-report.md`](pilot-report.md) for details.
- Clean install, typecheck, 78 unit tests, production build, Git-history secret scan, app-only Docker smoke, three serial Atlas integrations, and local Playwright passed. A local Docker registry stall was resolved with host networking for the build only (runtime smoke used network isolation); Atlas integration passed when run separately in serial mode after an intermittent connection failure in the parallel run.
- The opt-out fault test committed upstream, lost the reply, and recovered from Atlas in a new service instance. Bot and human replies and the sibling reminder remained blocked before dispatch and while the result was pending/unknown. Two attempts reused the same key/body; one upstream opt-out and one committed event. Playwright verified a Hinglish STOP blocked the authenticated ops send. P1/P2 and live disposable demo polling smokes passed from the candidate with no change to the owner's demo.
- Awaiting owner approval/provisioning of always-on hosting. Render still reports one Free instance and `8f866d1` live. A readiness probe returned 503 before a later 200; no hosting change, push, or deployment was made. Post-deploy exact-commit check, disposable judge/readback smoke, and incognito ops walkthrough remain open. No publication or submission.

## P4 deployment — 2026-12-26, 20:54 IST

With the owner's approval to deploy ahead of the hosting upgrade, pushed only tested code SHA **`6933780f14fc2a07ef1928e494a40a3e24aa5adb`** to the existing private repo. Render reports deploy **`dep-dcntn56q1p3s73ccnbvg`** live for that exact full SHA; HTTPS `/readyz` returned 200. Render is still Free; no paid or workspace change was made.

- Deployed P1 judge smoke passed on a fresh disposable tenant: both judge POSTs returned 200; independent shipment GET confirmed one reattempt for 2026-12-28 morning IST. Anonymous inbox access returned 401; the demo operator could not list or open the evaluator case (detail 404).
- The first deployed P2 smoke stopped after the negative pincode check, during address correction/confirmation; failure cause was not established. A new disposable-tenant run passed address, prepaid, RTO and STOP with independent TMS readback; the negative pincode left the address unchanged. A separate deployed Hinglish probe passed: an unrelated “stop by tomorrow” did not opt out; an explicit stop-sending request returned one acknowledgment; a later booking request and repeated STOP returned no replies. TMS independently showed one opt-out event and no reattempt. Fault injection remained local.
- The incognito Playwright walkthrough passed using the private judge handoff and fresh operator/customer Chromium contexts. The deployed code, demo tenant settings, credentials, and repo visibility were not changed during verification. No publication or submission. Owner follow-up: upgrade the service to always-on and confirm availability through Jan 31.

## Feature freeze verification — 2026-12-26, 22:54 IST

No application code, environment settings or deployment changed. Render still reported **`6933780f14fc2a07ef1928e494a40a3e24aa5adb`** live (`dep-dcntn56q1p3s73ccnbvg`); public HTTPS `/readyz` returned 200.

- **Live address correction: 3/3 passed**, each with a new disposable TMS tenant, a fresh synthetic address-issue shipment and a distinct synthetic address. Each run independently checked that an unserviceable pincode left the TMS address unchanged, the app asked for consent on a serviceable replacement, and the confirmed write matched `line1`, `landmark`, `city`, and `pincode` exactly via direct TMS shipment GET. Each produced one `ADDRESS_UPDATED`, no new attempt, and status `NDR`. Run 2's first independent GET returned HTTP 500; one retry of that GET succeeded. The earlier address-confirmation failure did not recur and **its cause remains unknown**.
- **Judge access:** Playwright passed in fresh isolated Chromium contexts using only the ignored private judge handoff. Cleared inherited login values before starting; `.env.ops` was not loaded. Sign-in, takeover, bot silence, human reply, release and sign-out passed. No shared demo shipment write was made.
- **Pre-publication scan:** Gitleaks (redacted) returned no findings in the tracked worktree or Git history. A second scan of 68 tracked files, 173 history/reflog blobs and the built browser assets found no configured secret values, tracked private paths, matches to 300 raw pilot rows or 75 distinct long pilot turns, or exact copies of the private pilot artifacts. The private handoff and raw pilot files remain ignored. Repo visibility and submission remain owner-only.

## Judge access verification — 2026-12-26, 23:12 IST

Verified live Render commit `40364eb` (deploy `dep-dcnvl8uq1p3s73cfhhk0`) using the existing `/ops` login. Playwright passed in two fresh Chromium contexts with no saved login and only the synthetic URL, email, and password from the private handoff; inherited login values were cleared and `.env.ops` was not loaded. The login saw two synthetic cases. The walkthrough opened customer chat, took over, observed silence/no new TMS write, sent and viewed a human reply, released to bot, and signed out. The shared case's TMS command was unchanged.

Direct HTTPS checks with the authenticated demo cookie: synthetic inbox/detail 200; anonymous inbox 401; a fresh disposable evaluator case was absent from the list, detail returned 404, and all five operator mutations (`takeover`, `release`, `resolve`, `notes`, `messages`) returned 404 for that case. Five representative direct admin/settings/users/reset requests returned 404. No admin handler is mounted. No credentials, evaluator IDs, or private files were logged or committed.

The README now has a repeatable Judge walkthrough. No official private credential channel could be verified from the materials available here; credential handoff remains blocked on the owner identifying one or explicitly approving publication of the synthetic-only password. The live service is still Free and can cold-start. Recheck the synthetic cohort before judging if retained cases expire. No new login flow, server change, publication or submission.

## Public synthetic judge login — 2026-12-26, 23:18 IST

Owner approved making only the dedicated synthetic login public in the README. Generated a new demo-only password; it did not match any configured local secret. Updated just `OPS_DEMO_PASSWORD_HASH` in Render, invalidating existing demo sessions without touching the TMS, Atlas, or evaluator credentials. Render deploy `dep-dcnvqvmi0phs73cm25kg` served `40364eb`; public `/readyz` returned 200.

Read the sign-in URL, email and password directly from the README and ran Playwright twice sequentially in separate fresh Chromium contexts. Both operators viewed the synthetic cohort, took over, saw no bot reply/new write, sent a human reply, released, and signed out. Direct HTTP with the new public login exposed two synthetic cases; anonymous inbox returned 401. A fresh disposable evaluator case was absent from the list and its detail plus all five ops mutations returned 404. Five representative admin/settings/users/reset requests returned 404. The walkthrough did not mutate a shared shipment in TMS.

Only the approved public login appears in the README. Neither private environment file nor any infrastructure credential is tracked or published. Repository visibility stays private; no submission. Remaining operational caveats: Render Free can cold-start, and the owner should check the retained synthetic cohort immediately before judging.

## Northflank cutover verification — 2026-12-27, 12:49 IST

Verified the owner-operated migration to `https://dellivery.defnvary.com`. Read-only Northflank MCP confirmed one configured instance for `default/dellivery-ndr-rescue`, build `SUCCESS`, deployment `COMPLETED`, bound custom domain, and deployed SHA `1da6551fcc43d86feb09bf8efafe507b46377863`. Public HTTPS `/healthz`, `/readyz`, and `/ops` returned 200. The provider documents always-on/no-sleep services even on Sandbox. This verifies the replacement for the Render Free idle policy; it is not a measured 15-minute no-traffic test, a restart test, or proof of uptime through Jan 31. No Northflank subscription, plan, settings, credentials, or deployment were changed.

- Both judge POSTs passed on a new disposable tenant. Independent TMS readback confirmed exactly one reschedule. A separate disposable run verified the rejected pincode left the address unchanged, the address correction matched, and prepaid, return, and STOP each had one matching TMS event. Post-STOP requests staged no booking and received no replies.
- Two consecutive fresh incognito-style Playwright sessions passed with only the public README login: takeover, bot silence, human reply, release, and logout. Anonymous inbox returned 401, the demo operator could not list the evaluator case or access its detail (404), and five representative direct admin/settings/users/reset requests returned 404. No shared demo shipment write was made.
- README and release checklist now point to Northflank. Availability and synthetic cohort retention through Jan 31 remain operational follow-ups. No public repo change or submission.

## Milestones

- [x] P0 — skeleton, live TMS contract probe, Atlas dev/test, public HTTPS readiness, and hosted restart persistence verified
- [x] P1 — judge-to-TMS reattempt, local crash recovery, and deployed disposable-tenant smoke verified
- [x] P2 — local checks, live disposable demo poll and production judge-to-TMS smoke verified
- [x] P3 — ops, metrics, P1/P2 regressions and deployed private-context walkthrough verified
- [x] P4 — safety gate and Northflank live verification passed; continued uptime and submission are owner follow-ups

For each session append: date/time IST, changed paths, model/tool use (if any), what the entrant independently reviewed, commands and results, live/redacted evidence, open risks, next action. For each assumption from the specs record `verified`, `changed`, or `still unknown` with a short explanation. Never include bearer, customer text or raw TMS response examples.
