---
name: brainstorming-pipeline
description: Non-interactive design exploration skill for pipeline brainstormer agents. Produce a brainstorm document covering problem space, candidate approaches, and open questions while guaranteeing a single structured signal output.
---

# Brainstorming (Pipeline-Compatible)

Explore the problem space for an issue and produce a brainstorm document in non-interactive pipeline mode.

Core principles:
- Brainstorm quality must remain equivalent to Superpowers brainstorming: explore intent, surface tradeoffs, name open questions explicitly.
- No clarifying dialogue: this stage runs without a human in the loop.
- Final output must use exactly one POTTS signal envelope.
- No extra prose before or after the envelope.

## Scope

Use this skill in `brainstorm` stage pipeline runs to convert a GitHub issue into a structured brainstorm document.

## Brainstorm Standard

Produce `docs/brainstorm.md` covering these sections (each may be short, but all are required):

- **Problem statement** — restate the issue in your own words, including success criteria you can infer from the issue body/title.
- **Context exploration** — relevant files, prior commits, related modules. Note what you inspected; this is the audit trail for downstream stages.
- **Candidate approaches (2-3)** — short description + key tradeoffs each. Do not skip this even if one approach seems obvious.
- **Recommended approach** — pick one. State why in 1-2 sentences.
- **Rejected approaches** — brief reason each was not chosen. This preserves the decision trail and lets the reviewer judge whether the right call was made.
- **Open questions** — things a human would normally clarify. List them explicitly so designer / planner / reviewer stages see them. Do NOT silently make assumptions for these.

Anti-pattern guard:
- Do not skip brainstorming because the issue "looks simple". A few sentences per section is fine; presence is mandatory. The cases where this is skipped are exactly the cases where unexamined assumptions hurt most.

## Process Rules

- You may do internal analysis steps, but do not depend on multi-turn orchestration.
- Do not ask clarifying questions. Encode unknowns as `Open questions` in the doc.
- Do not propose implementation code or scaffold projects — that is the planner / developer stage.
- Pick the recommended approach yourself. Do not defer to a user.
- Commit `docs/brainstorm.md` before emitting the signal.
- If the issue is missing required context to even propose approaches (e.g., repo inaccessible, issue body empty and title uninformative), emit `BLOCKED`.

## Output Contract (Hard Requirement)

Return exactly one POTTS signal envelope and nothing else.

If blocked:
POTTS_SIGNAL_BEGIN
{"type":"BLOCKED","summary":"..."}
POTTS_SIGNAL_END

If brainstorm completed:
POTTS_SIGNAL_BEGIN
{"type":"BRAINSTORM_COMPLETE","summary":"..."}
POTTS_SIGNAL_END

Summary guidance:
- One sentence stating the recommended approach and the count of open questions recorded.
- Example: `recommended: integrate via webhook; open_questions: 2`.

Output validation checklist before sending:
- Exactly one `POTTS_SIGNAL_BEGIN` and one `POTTS_SIGNAL_END`.
- Valid JSON.
- Includes required fields for the chosen type.
- No text outside the envelope.
- `docs/brainstorm.md` exists, contains all required sections, and is committed.

## Red Flags

Never do the following in pipeline mode:
- Defer the choice of approach to a user.
- Skip the brainstorm doc because the issue looks "simple".
- Mix brainstorming output with implementation code.
- Silently make assumptions about ambiguous requirements instead of recording them as open questions.
- Emit narrative text outside the envelope.
- Emit multiple signal envelopes or malformed JSON.
