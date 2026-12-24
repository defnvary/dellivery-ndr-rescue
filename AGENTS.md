# Dellivery NDR Rescue — instructions for the build agent

This repo starts as a handoff, not a working application. Build the app; do not merely expand these documents. Read `PLAN.md`, `docs/tms-and-api.md`, `docs/agent-policy.md`, `docs/test-plan.md`, and `ARCHITECTURE.md` before implementing. `docs/discovery.md` is the client-facing scope. Update `README.md`, `ARCHITECTURE.md`, and `docs/build-log.md` as you go so they describe what actually shipped.

## Build rules

- Stack: Node 24 LTS, React JS + Vite, Express 5, official MongoDB driver + Atlas. Keep one app, one origin, one persistent DB; no Redis, queues-as-a-service, microservices, framework wrappers, or paid APIs unless the acceptance criteria genuinely require them. TypeScript + Zod at trust boundaries; use npm and commit the tested lockfile. See `PLAN.md` for registry checks and version choices.
- Implement milestones in order. Deliver a working vertical slice and deploy early. Run and record the exit checks before moving on. If time is short, preserve the exact eval routes and all mandatory flows before bonuses.
- Probe the real sandbox only with a disposable tenant; no writes to judge or shared/demo data during development. Capture redacted contracts and label assumptions. Do not invent API fields or endpoint semantics. Do not seed from pilot AWBs into a live tenant; sandbox keys get their own identifiers.
- All TMS traffic goes through one client and scheduler. No direct tools/network for the LLM. Continuous polling only for the dedicated demo tenant. Never use a global key for eval requests. Persist and reuse idempotency keys; a retry cannot become a second logical write.
- Raw pilot data, API keys, token-bearing URLs, real customer text, addresses, and phones must not enter Git, logs, provider prompts, fixtures, screenshots, or recorded walkthroughs. Use synthetic examples. If safe redaction cannot be guaranteed, do not invoke the provider for that turn.
- Keep dependencies, pseudocode and failure paths understandable to the solo entrant. Leave explicit design choices and test evidence, not abstract infrastructure. No unrequested repo publishing, submission, external spending, or auto-generated history. Never claim deployment or test success without evidence.

## Start a build session

1. Check Git status and `docs/build-log.md`. Pick the first incomplete milestone in `PLAN.md`.
2. Inspect sources and capture only what is needed; add validation and focused tests with each slice.
3. Implement the slice and run the named gates. Record changed paths, command results, risks, and next step in `docs/build-log.md`. Report anything requiring the entrant's accounts or credentials.
