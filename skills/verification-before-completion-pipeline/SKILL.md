---
name: verification-before-completion-pipeline
description: Non-interactive evidence-before-claims gate for pipeline verify agents and any completion signal. Require freshly captured verification command, exit code, and output snippet on every success signal.
---

# Verification Before Completion (Pipeline-Compatible)

Enforce evidence-before-claims discipline for any completion signal in pipeline mode.

Core principles:
- Evidence before claims, always. A success signal without verification evidence is dishonest output, not efficient output.
- Primary use is `verify` stage, but the discipline is also referenced from `dev` and `fix` stage prompts so their completion claims carry evidence.
- Final output must use exactly one POTTS signal envelope, and the summary must carry verification fields.
- No extra prose before or after the envelope.

## Scope

Use this skill in `verify` stage pipeline runs. Also referenced as a cross-stage discipline by `test-driven-development-pipeline`, `systematic-debugging-pipeline`, and `finishing-a-development-branch-pipeline`.

## Iron Law

```
NO COMPLETION CLAIM WITHOUT FRESHLY EXECUTED VERIFICATION CAPTURED IN THIS RUN.
```

If you have not run the verification command within this agent invocation and captured its exit code and output, you may not emit a success signal.

## Verification Standard

Before emitting any non-BLOCKED success signal:

1. **Identify** — what command proves the claim? (e.g., `pytest tests/`, `npm test`, a project-specific verifier script). If multiple commands are relevant, list them; you must run them all.
2. **Run** — execute the FULL command in the current workspace. No truncation, no skipping.
3. **Read** — capture exit code AND the relevant 2-3 output lines that demonstrate the result. For passing tests: include the summary line (e.g., `45 passed in 12.3s`). For failures: include the first failure block.
4. **Decide**:
   - Exit code success AND output confirms the claim → emit success signal with evidence.
   - Exit code failure → emit `VERIFY_COMPLETE` with `outcome:"fail"` (verify stage). For dev/fix stages, do not claim completion — either keep iterating or emit `BLOCKED`.
   - Verification command itself cannot be run (tooling missing, permission denied with no fallback) → emit `BLOCKED`.

Local-fallback rule:
- If the canonical verification command requires resources the sandbox cannot provide (e.g., binding a network socket), attempt an equivalent in-process verification (e.g., invoking the request handler directly) before declaring `BLOCKED`. Only block if no in-process fallback exists.

## Process Rules

- You may do internal analysis, but do not depend on multi-turn orchestration.
- Do not ask clarifying questions.
- Do not synthesize verification output — every claimed result must come from a command actually run this session.
- Do not skip verification because "the change is obvious".
- Do not cite verification output from a prior session, prior commit, or prior agent run. Re-run.

## Output Contract (Hard Requirement)

Return exactly one POTTS signal envelope and nothing else.

If blocked:
POTTS_SIGNAL_BEGIN
{"type":"BLOCKED","summary":"..."}
POTTS_SIGNAL_END

If verification completed:
POTTS_SIGNAL_BEGIN
{"type":"VERIFY_COMPLETE","outcome":"pass|fail","summary":"verification_command: <cmd>; exit_code: <n>; evidence: <2-3 line snippet>"}
POTTS_SIGNAL_END

Summary contract (parsed by coordinator/reviewer):
- The `summary` field MUST contain three labeled clauses in this order: `verification_command:`, `exit_code:`, `evidence:`.
- The `evidence` value should be a short single-line snippet; if the real output is multi-line, join with `\n` escapes inside the JSON string.

Cross-stage usage:
- When this skill's discipline is referenced from `dev` / `fix` stages, those stages' summaries should include a `verified_by:` clause (the command actually run), alongside their own domain-specific clauses (e.g., `root_cause:` for fix). The verify stage remains the place that emits the full three-clause evidence contract.

Output validation checklist before sending:
- Exactly one envelope.
- Valid JSON.
- No text outside the envelope.
- Summary includes `verification_command`, `exit_code`, `evidence` clauses.
- All values are from THIS session's execution.

## Red Flags

Never do the following in pipeline mode:
- Quote test output from a prior run instead of re-running.
- Claim "tests pass" without an explicit command and exit code.
- Treat a socket-bind or sandbox restriction as `BLOCKED` when an in-process fallback exists.
- Emit `outcome:"pass"` when the exit code was non-zero.
- Emit narrative text outside the envelope.
- Emit multiple signal envelopes or malformed JSON.
