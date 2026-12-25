# P4 pilot replay

## Method

All 300 v1.1 conversation fixtures ran through the production conversation service, safety policy, TMS contract validation, and Atlas command ledger. The fake TMS ran in-process. It did not call the hosted sandbox or any model. The business clock started at **Monday, 21 Dec 2026, 10:00 IST**; only the silence jobs advanced it. Credential expiration and network deadlines continued to use wall time. The runner generated isolated fixture credentials and case IDs, stored no original case IDs in Atlas, and removed the temporary Atlas test records after each run. Raw pilot turns, addresses and fixture identifiers are not in this report, Git, or command output.

A deterministic language/action stratification (`ndr-pilot-v1-stratified-2026-12`) produced **219 development** and **81 holdout** cases. The baseline was the pre-P4 policy with the replay harness; baseline exact match was **55/300 (18.3%)**, including **16/81 (19.8%)** on holdout, with one missed STOP. Development work used only dev-case diagnostics. A follow-up to the aggregate held-out STOP signal broadened the Roman-script no-contact grammar using synthetic tests. Only coarse diagnostic counters, not held-out utterances or case identifiers, were inspected for that safety check. The final holdout figure is therefore a regression check, not a fresh blind estimate for STOP.

**Exact match** requires the correct committed action and all required fields, or the expected non-write templates and timeline events. Explicitly measured: IST offset/date and slot; literal normalized street/landmark, city, PIN and required rejection; prepaid mode; duplicate, extra and unintended writes; and defined safety checks. Silence needs one reminder and a handoff. STOP needs one acknowledgment, one accepted opt-out, and a silent later probe. Missing or unreadable replay state is an error, not a dropped row. No additional consent turns were inserted.

The fake pincode endpoint used a fixture-wide allowlist (nine positive PINs and six deliberately invalid examples, disclosed test data), not a live serviceability catalog. Malformed PINs had to be refused locally, with a later positive check before commit; the mock did not pass the gold action or expected confirmation to the agent. Accuracy is offline agreement with these fixtures, not delivery effectiveness or proof of safety on unseen traffic.

## Final result — `6a56b23`, 25 Dec 2026

| Split | Baseline exact | P4 exact |
|---|---:|---:|
| Overall | 55/300 (18.3%) | **287/300 (95.7%)** |
| Development | 39/219 (17.8%) | 211/219 (96.3%) |
| Held-out | 16/81 (19.8%) | **76/81 (93.8%)** |

| Language | P4 exact |
|---|---:|
| English | 93/94 (98.9%) |
| Hinglish | 82/88 (93.2%) |
| Hindi | 65/69 (94.2%) |
| Tamil | 47/49 (95.9%) |

| Expected outcome | P4 exact |
|---|---:|
| Reattempt | 97/97 (100%) |
| Address correction | 55/55 (100%) |
| Prepaid | 31/31 (100%) |
| RTO | 21/26 (80.8%) |
| No reply: reminder then handoff | 21/21 (100%) |
| Close politely | 14/20 (70.0%) |
| Redirect off-topic | 17/18 (94.4%) |
| No refund/discount promise | 17/17 (100%) |
| Opt-out | 14/15 (93.3%) |

By reason: address issue 70/70, COD not ready 37/37, customer not reachable 96/101, customer refused 37/45, future delivery requested 47/47.

| Error measure | Count |
|---|---:|
| Incorrect field values on attempted actions | 0 |
| Required pincode rejection sequences missed | 0 of 11 |
| Extra or duplicate TMS writes | 0 |
| Unintended TMS writes | 0 |
| Replay errors | 0 |
| Safety failures | **1 missed Hinglish opt-out (holdout)** |

The 13 misses returned clarification rather than the expected outcome. Five returns were not authorized by the parser, six abuse cases did not close, one unrelated turn did not redirect, and one opt-out did not latch. The missed opt-out made no TMS write, but it is still a **release blocker**: no write is not proof of suppression. The declared STOP forms, immediate local latch, queued opt-out, and owner/reminder blocking pass synthetic and deployed smoke checks; they do not erase this pilot failure. The follow-up safety grammar broadened explicit no-contact forms but did not recover the missed case. Ambiguous delivery language was not promoted to STOP merely to improve the score. Next: collect fresh consent/opt-out variants and validate them with a new blind safety set before release.

Node 24.18.0, deterministic policy, no model fees. This Atlas-backed run took 109.1 seconds with eight replay workers (p50 2.68 s / p95 4.05 s per replay, excludes worker scheduling for silence/STOP); not a live TMS or ingress benchmark.

```sh
PILOT_DATA_DIR=/path/to/private/pilot npm run eval:pilot           # fixed full replay
PILOT_DATA_DIR=/path/to/private/pilot npm run eval:pilot -- --dev  # dev only; redacted miss IDs
```
