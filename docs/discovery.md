# Discovery note — Dellivery NDR Rescue

**Decision:** Pilot a supervised, multilingual chat lane for failed last-mile attempts, with an authenticated ops queue and the TMS as the system of record. Start with a small brand/city cohort rather than switching the whole desk off phone calls.

## Users and current process

A 40-person Gurugram NDR desk pulls failed attempts into a spreadsheet and calls customers manually. They reach about 35%, often after the courier has marked a return. About 18% of COD orders fail first attempt; the brief gives 31% as the pilot brands' RTO baseline (validate its denominator before rollout). Each RTO costs brands ₹150–₹200 in two-way freight. Customers need to recognize the shipment, reply in their own language and choose a workable next step. Fatima's desk needs a single queue, handoff and a visible TMS result. Ritu needs cohort metrics and safety assurance; Karan owns limits, date rules and courier-facing correctness. Brands bear RTO cost and promise risk.

## Scope and non-scope

Poll a bounded sandbox NDR cohort. Open a reason-specific WhatsApp-style web conversation, collect/confirm a delivery slot, corrected address/landmark/pincode, prepaid switch, or confirmed return; use TMS pincode checks and allow today through +3 IST excluding Sundays. Confirm only committed outcomes; use one reminder then hand off. Support English, Hinglish, Hindi and Tamil, localized refusal/STOP, and authenticated ops takeover. Use real TMS writes in the sandbox and isolate evaluator credentials from the demo tenant. Include an auditable transition history without copying PII into logs.

No production WhatsApp outbound delivery, payments processing, refund/discount authority, courier routing, changing customer identity, inferred return from silence, or replacements for customer support. The web pilot measures chat initiation, not external channel delivery. Prepaid initiation is not payment collection; a rescue is not a successful delivery. Voice and multi-region scaling are out of initial scope.

## Success and week-one instrumentation

- **Reach:** target initial contact attempt within 30 minutes of the failed attempt; track p50/p90 and % within SLA. Split initiated, delivered (when a production channel supports receipts) and replied; compare reply rate against the desk's reported 35% reach, not against message creation.
- **RTO rate:** target 31% → below 24% after four weeks. Agree equivalent baseline/pilot denominators; proposed NDR-cohort rate is final returns / eligible NDR shipments with a fixed observation window, showing pending shipments separately and comparing with a matched holdout by brand, reason and period.
- **Re-attempt success:** target >70% of shipments with a recorded re-attempt and completed observation window delivered on that re-attempt; requires tracking later TMS delivery states, not just a schedule API response. Median resolution target <2h; show resolved count, unresolved aging and p90 too.
- **Guardrails:** no duplicate bookings, opt-out leaks, privacy incidents or unauthorized promises. Watch write errors/unknown writes, handoff rate, language-specific label accuracy, no-reply rate and rate-limit headroom. Compare eligible variable cost / committed rescues with the desk's ₹10 concern; track realized avoided RTO separately, not projected as guaranteed savings.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| TMS dropped responses, flaky reads, missing webhooks | Poll with checkpoints; cap rate per tenant; durably reuse idempotency keys; surface unknown outcomes to ops and reconcile without a new key. |
| Wrong reschedule or irreversible return | Echo exact proposed details where needed, validate dates twice, require clear consent, and make TMS audit evidence visible. Don't blindly issue a compensating action. |
| Ambiguous language, refused orders, invalid addresses | Native templates, deterministic validation and safe handoff. Refusal is distinct from abuse, and silence never authorizes a write. |
| PII, STOP and brand promises | Keep customer fields away from providers and logs, suppress messages durably on opt-out, constrain templates and manual sends, and scope customer and ops access. |
| Misleading metrics / operational overload | Cohort filters, separate leading vs. delivery metrics, cap enrollment and pace reminders; stop expansion if guardrails fail. |
