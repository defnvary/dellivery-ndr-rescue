# Release checklist and walkthrough prep

## Release gates

1. Provision Atlas + always-on Node service (owner creates/accounts approves costs; confirm service stays up through 31 Jan). Set real secret-manager values, startup migration/index safeguards, correct app URL, dedicated demo key and operator auth, enable eval on judge deployment. Configure rate budgets/timeouts to fit hosting ingress and keep single instance while limiter is process-local. Demo enrollments tightly capped. No sleeping free service without verified uptime.
2. Rebuild clean with `npm ci`, typecheck, tests and production build; run smoke against disposable TMS tenant and live eval JSON with only the required fields. Purge secrets from command output/history and do not paste bearer into a public terminal recording. Keep evidence by timestamp, commit and redacted result. Rehearse failure/pending paths with fake TMS, not the real demo tenant.
3. Verify incognito no dependency on entrant account: README setup/test login, same-origin app/API, landing, synthetic chat, ops takeover, metric reset/safe repeatable fixtures, judge endpoints on exact paths and flags. Verify unknown status and reconnect behavior without displaying personal data. Confirm public ops is isolated from all evaluator sessions and real secrets/data.
4. Scan tracked files and Git history for keys (sandbox/model/database/session), real PII, raw pilot data, cleartext high-privilege passwords and generated output. If leaked, rotate and remove from history before making public. Ensure a genuine public repo created after brief unlock; keep regular real commits, never backdate. Validate `README.md`, `.env.example`, `ARCHITECTURE.md`, and `docs/discovery.md` in final tree. Report known gaps honestly.
5. Entrant opens both URLs unauthenticated, checks URLs and 3-line statement, then submits before Sun 27 Dec 23:59 IST. Links lock; monitor health through Jan 31. No claim of passing a hidden test unless independently observed.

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
