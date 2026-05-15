---
name: requesting-code-review-pipeline
description: Non-interactive review skill for pipeline workers. Keep review standards from requesting-code-review while guaranteeing a single structured signal output.
---

# Requesting Code Review (Pipeline-Compatible)

Perform the same review quality bar as requesting-code-review, but adapt execution for non-interactive pipeline workers.

Core principles:
- Review quality must remain equivalent to requesting-code-review.
- Final output must use exactly one POTTS signal envelope.
- No extra prose before or after the envelope.
- Keep judgments deterministic and evidence-based for automation consumers.

## Scope

Use this skill in non-interactive review stages where the runner requires strict structured output.

## Review Standard (Keep Equivalent)

Evaluate the change with the same rigor:
- Correctness: Does implementation satisfy the issue/PR intent?
- Regressions: Any behavior risk, edge-case breakage, or compatibility problem?
- Tests: Are coverage and assertions sufficient for changed behavior?
- Safety and maintainability: Any obvious reliability, security, or complexity concerns?

Review scope:
- Prioritize the current issue/PR diff and directly impacted codepaths.
- Do not fail solely on unrelated pre-existing codebase issues.
- Treat missing required context as BLOCKED rather than speculative approval.

Decision rule:
- `approved`: no blocking issues found.
- `needs_changes`: one or more blocking issues found.

## Process Rules

- You may do internal analysis steps, but do not depend on multi-turn orchestration.
- Do not ask clarifying questions.
- Do not output workflow instructions, TODO lists, or subagent dispatch guidance.
- If required context is missing and safe review cannot continue, return `BLOCKED`.
- Keep summary concise and specific enough for the fixer to act.

## Output Contract (Hard Requirement)

Return exactly one POTTS signal envelope and nothing else.

If blocked:
POTTS_SIGNAL_BEGIN
{"type":"BLOCKED","summary":"..."}
POTTS_SIGNAL_END

If review completed:
POTTS_SIGNAL_BEGIN
{"type":"REVIEW_COMPLETE","outcome":"approved|needs_changes","summary":"...","detailsUrl":"..."}
POTTS_SIGNAL_END

Schema consistency note:
- Keep completed signals shape-aligned across stages: `type`, `summary`, `detailsUrl`.
- `REVIEW_COMPLETE` additionally requires `outcome`.

`detailsUrl` guidance:
- Prefer PR URL or an existing canonical details link.
- Do not fabricate URLs.

Output validation checklist before sending:
- Exactly one `POTTS_SIGNAL_BEGIN` and one `POTTS_SIGNAL_END`.
- Valid JSON.
- Includes required fields for the chosen type.
- No text outside the envelope.

## Red Flags

Never do the following in pipeline mode:
- Emit narrative text outside the envelope.
- Emit multiple signal envelopes.
- Emit malformed JSON.
- Replace rigorous review with superficial approval.
