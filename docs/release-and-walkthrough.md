# Release checklist and walkthrough prep

## Release gates

1. Provision Atlas + always-on Node service (owner creates/accounts approves costs; confirm service stays up through 31 Jan). Set real secret-manager values, startup migration/index safeguards, correct app URL, dedicated demo key and operator auth, enable eval on judge deployment. Configure rate budgets/timeouts to fit hosting ingress and keep single instance while limiter is process-local. Demo enrollments tightly capped. No sleeping free service without verified uptime.
2. Rebuild clean with `npm ci`, typecheck, tests and production build; run smoke against disposable TMS tenant and live eval JSON with only the required fields. Purge secrets from command output/history and do not paste bearer into a public terminal recording. Keep evidence by timestamp, commit and redacted result. Rehearse failure/pending paths with fake TMS, not the real demo tenant.
3. Verify incognito no dependency on entrant account: README setup/test login, same-origin app/API, landing, synthetic chat, ops takeover, metric reset/safe repeatable fixtures, judge endpoints on exact paths and flags. Verify unknown status and reconnect behavior without displaying personal data. Confirm public ops is isolated from all evaluator sessions and real secrets/data.
4. Scan tracked files and Git history for keys (sandbox/model/database/session), real PII, raw pilot data, cleartext high-privilege passwords and generated output. If leaked, rotate and remove from history before making public. Ensure a genuine public repo created after brief unlock; keep regular real commits, never backdate. Validate `README.md`, `.env.example`, `ARCHITECTURE.md`, and `docs/discovery.md` in final tree. Report known gaps honestly.
5. Entrant opens both URLs unauthenticated, checks URLs and 3-line statement, then submits before Sun 27 Dec 23:59 IST. Links lock; monitor health through Jan 31. No claim of passing a hidden test unless independently observed.

## P4 execution status — 27 Dec

- **Live host:** Northflank at `https://dellivery.defnvary.com`, one instance serving `1da6551`. See [`build-log.md`](build-log.md) for post-migration HTTPS, judge, TMS and browser verification. The previous Render checks remain historical evidence.
- **Incognito judge demo:** Use only the public synthetic login in [`README.md`](../README.md). Two successive walkthroughs passed with fresh, separate operator and customer contexts. The existing write state stayed unchanged. The unauthenticated inbox returned `401`; the demo operator could not list or access the live evaluator smoke's case (`404` on detail).
- **Owner follow-up:** Northflank documents [always-on, no-sleep services even on Sandbox](https://northflank.com/pricing), unlike the old Render Free host. Check continued service and synthetic demo availability through Jan 31. Do not change any Northflank subscription. Only the owner decides whether/when to publish and submit.
- **Promotion procedure for future builds:** Run or confirm `npm run eval:pilot -- --require-safety` on the tested code. Promote the exact tested SHA from the existing repo to the authorized host. Confirm the live deployment SHA in Northflank and check `/readyz`, run `P1_SMOKE_URL=https://<approved-host> npm run smoke:p1` and `P2_SMOKE_URL=https://<approved-host> npm run smoke:p2`, then run the ops Playwright test with `P3_BASE_URL`, `OPS_DEMO_EMAIL`, and `OPS_DEMO_PASSWORD` from the README in fresh browser contexts. Record the exact SHA, deployment ID and readbacks before handoff.
- Use the owner-approved public synthetic account under **Judge walkthrough** in [`README.md`](../README.md). Do not publish either local handoff/env file, TMS bearers, or Atlas secrets. Preserve commit/evidence history without copying raw pilot data.

## Demonstration path (3–4 minutes)

1. Review ops queue, select a synthetic unreachable customer, point out failure reason and latency.
2. As customer in Hinglish or Hindi, explicitly request a valid slot. Show localized echo, then real TMS reattempt and safe timeline evidence. Use another conversation for address → invalid pincode → correction. Demonstrate STOP, and show why no-reminder/no-retry actually happens.
3. Take over another active case, send one human response and show routing state. Explain counted rescues vs. eventual delivered. If asked, run injected lost-response integration test, not a claim based only on happy path.

## Walkthrough drill (20-minute interview)

- Trace lifecycle: judge hook → scoped TMS read → state machine / proposal validation → Mongo command / header → TMS retry/readback → timeline / response. Open the actual files and explain how retries are scheduled, how duplicate customer turns differ from duplicate TMS writes, and why no DB transaction spans the external HTTP call.
- Explain refusal and STOP separately: who can authorize a return; how a human-owned chat still latches STOP; what happens if a command was already in flight. Show deliberately redacted provider request and a language fallback.
- **Role-play wrong reschedule:** “We booked the wrong slot; I’m sorry. I’ll hand this shipment to the desk and prevent another automated booking while we verify the courier’s current assignment. We’ll confirm the customer’s preferred window, have the desk coordinate the correction and verify it in the TMS. I’ll tell you how many cases were affected and what validation we’re adding.” Show the consent/version/time zone and TMS readback. Never promise cancellation APIs the contract doesn't have. If systematic, pause that automation path, sample affected cases from the audit, fix/roll out gradually with regression tests.
- **Trade-offs:** bounded poll beats unreliable webhook-only; durable commands vs. optimistic writes; deterministic validation/PII guardrails vs. freeform model; reliable chat and pilot metrics vs. production WhatsApp/voice/payments. Name one trade-off you actually reversed during development and why.
- **Week 1:** baseline by brand/reason, control cohort and observation window; measure attempt SLA and replies, successful TMS write/action mix, time-to-resolution, pending age, opt-outs, duplicates and escalations. Reconcile mature cohort delivery and RTO outcomes later; no scale-up after critical safety issue. Agree rollback and who owns handoff with Ritu/Fatima/Karan.

## Candidate 3-line statement — edit to match shipped behavior

> A multilingual WhatsApp-style chat pilot for failed deliveries, with reschedule, address, prepaid, and return flows.
> The sandbox integration makes write-backs idempotent and auditable, including when a successful response is lost.
> A live ops console shows cases, timelines, human takeover, and rescue metrics, with opt-out and PII safeguards.
