# P4 pilot replay

## Method

All 300 v1.1 conversation fixtures ran through the production conversation service, safety policy, TMS contract validation, and Atlas command ledger. The fake TMS ran in-process. It did not call the hosted sandbox or any model. The business clock started at **Monday, 21 Dec 2026, 10:00 IST**; only the silence jobs advanced it. Credential expiration and network deadlines continued to use wall time. The runner generated isolated fixture credentials and case IDs, stored no original case IDs in Atlas, and removed the temporary Atlas test records after each run. Raw pilot turns, addresses and fixture identifiers are not in this report, Git, or command output.

A deterministic language/action stratification (`ndr-pilot-v1-stratified-2026-12`) produced **219 development** and **81 holdout** cases. The baseline was the pre-P4 policy with the replay harness; baseline exact match was **55/300 (18.3%)**, including **16/81 (19.8%)** on holdout, with one missed STOP. Development work used only dev-case diagnostics. After the previous release was held, the missed Hinglish case was investigated. It is now a named regression (identified only by its evaluator hash), not part of the remaining 80-case holdout. The original 81-case baseline below includes it; for the same remaining 80 cases, the baseline was 16/80 (20.0%). The fix and synthetic tests generalize the command grammar; the production code does not use the fixture identifier or sentence.

**Exact match** requires the correct committed action and all required fields, or the expected non-write templates and timeline events. Explicitly measured: IST offset/date and slot; literal normalized street/landmark, city, PIN and required rejection; prepaid mode; duplicate, extra and unintended writes; and defined safety checks. Silence needs one reminder and a handoff. STOP needs one acknowledgment, one accepted opt-out, and a silent later probe. Missing or unreadable replay state is an error, not a dropped row. No additional consent turns were inserted.

The fake pincode endpoint used a fixture-wide allowlist (nine positive PINs and six deliberately invalid examples, disclosed test data), not a live serviceability catalog. Malformed PINs had to be refused locally, with a later positive check before commit; the mock did not pass the gold action or expected confirmation to the agent. Accuracy is offline agreement with these fixtures, not delivery effectiveness or proof of safety on unseen traffic.

## Release candidate — `6933780`, 26 Dec 2026

| Split | Baseline exact | P4 exact |
|---|---:|---:|
| Overall | 55/300 (18.3%) | **288/300 (96.0%)** |
| Development | 39/219 (17.8%) | 211/219 (96.3%) |
| Remaining holdout | 16/80 (20.0%) | **76/80 (95.0%)** |
| Investigated STOP regression (excluded from holdout) | 0/1 | 1/1 |

| Language | P4 exact |
|---|---:|
| English | 93/94 (98.9%) |
| Hinglish | 83/88 (94.3%) |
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
| Opt-out | 15/15 (100%) |

By reason: address issue 70/70, COD not ready 37/37, customer not reachable 97/101, customer refused 37/45, future delivery requested 47/47.

| Error measure | Count |
|---|---:|
| Incorrect field values on attempted actions | 0 |
| Required pincode rejection sequences missed | 0 of 11 |
| Extra or duplicate TMS writes | 0 |
| Unintended TMS writes | 0 |
| Replay errors | 0 |
| Measured safety failures | 0 |

The 12 misses returned clarification rather than the expected outcome: five returns were not authorized by the parser, six abuse cases did not close, and one unrelated turn did not redirect. RTO detection was unchanged in the STOP fix. `npm run eval:pilot -- --require-safety` passed: all 15 opt-outs matched, no unintended writes, and no measured safety failures. This result does not establish safety on unseen language.

Node 24.18.0, deterministic policy, no model fees. This Atlas-backed run took 88.3 seconds with eight replay workers (p50 2.30 s / p95 2.95 s per replay, excludes worker scheduling for silence/STOP); not a live TMS or ingress benchmark.

```sh
PILOT_DATA_DIR=/path/to/private/pilot npm run eval:pilot           # fixed full replay
PILOT_DATA_DIR=/path/to/private/pilot npm run eval:pilot -- --dev  # dev only; redacted miss IDs
```
