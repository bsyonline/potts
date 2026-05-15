# Pipeline Skills Only — Design Spec

Date: 2026-05-02
Status: Draft

## Overview

Potts currently allows scanning and selecting arbitrary tool-native skills. In practice, many upstream skills are not reliably compatible with Potts pipeline constraints (single-signal, non-interactive, stage-specific behavior). This design removes the generic skill selection model and standardizes runtime skill usage to Potts-validated pipeline skills only.

Primary goals:
- Remove generic skills scanning and user selection end-to-end (UI + backend).
- Enforce stage-to-skill mapping to pipeline-adapted skills only.
- Block execution when required pipeline skills are missing.
- Guide users to the Skills page for manual installation.

## Non-Goals

- No automatic installation from the runtime block prompt.
- No backward-compatible optional mode to keep old generic skill selection.
- No mixed mode that allows arbitrary non-pipeline skill execution in pipeline stages.

## Decision Summary

1. Generic skill selection feature is deleted, not merely disabled.
2. Pipeline execution uses only Potts pipeline skill set.
3. Missing required pipeline skills causes strong blocking.
4. Block UI offers "go to Skills page" navigation only; users install manually there.

## Required Pipeline Skills

The system-level stage defaults are fixed to:
- dev -> test-driven-development-pipeline
- review -> requesting-code-review-pipeline
- fix -> receiving-code-review-pipeline

Tool backends expected:
- claude
- codex
- opencode

## Proposed Architecture

### 1) Skills Domain Model Simplification

Remove the concept of "enumerate all discovered skills and let users choose arbitrary ones" from product behavior.

Retain only:
- known pipeline skill identifiers
- per-backend installation status checks for those identifiers
- stage default mapping constrained to pipeline skill set

### 2) Runtime Selection Rules

For pipeline stages (dev/review/fix):
- only stage default pipeline skill is valid
- no fallback to first available non-pipeline skill
- manual override with non-pipeline skill is rejected

If stage default is configured but missing/unreadable:
- return no_skill and block execution before agent run

### 3) Blocking Policy

Blocking triggers:
- project startup preflight check
- stage execution preflight check

Blocking payload should include:
- code: missing_pipeline_skills
- missing skills list (by backend and stage impact)
- action: open_skills_page

Behavior:
- do not start agent process
- mark run as blocked with actionable message

### 4) Skills UI Transformation

Replace "skill selection" UX with "pipeline skills installation management" UX.

Show:
- required pipeline skills matrix by backend (claude/codex/opencode)
- install status per required skill
- "Go to install" affordance
- refresh status action

Do not show:
- arbitrary skill discovery lists as selectable runtime inputs

## Migration Strategy

### Data Migration Rules

1. Existing arbitrary stage defaults are invalidated unless they match required pipeline skills.
2. On startup, stage defaults are rewritten to required pipeline skills when files exist.
3. If required file does not exist, keep stage default unresolved and rely on blocking flow.
4. Existing agent skills arrays may retain historical entries for audit, but runtime ignores non-pipeline entries for stage execution.

### Compatibility Position

- This is a deliberate behavioral break for correctness.
- Users must install required pipeline skills to run pipeline stages.

## Implementation Plan (Phased)

### Phase 1: Backend Enforcement

- Remove/retire generic skills scan APIs from runtime path.
- Restrict selector to pipeline stage default only for pipeline stages.
- Add preflight pipeline skill check in coordinator before run.
- Emit standardized blocked signal for missing pipeline skills.

### Phase 2: UI Update

- Remove skills selection controls and related state.
- Add blocking banner/modal with "Go to Skills page".
- Build skills installation management panel focused on required pipeline skills.

### Phase 3: Cleanup

- Remove dead IPC contracts and stores tied to arbitrary skill selection.
- Remove obsolete tests and replace with pipeline-only invariants.
- Document migration behavior in release notes.

## Error Handling

Cases:
- required pipeline skill path missing
- unreadable skill file
- stale stage-default pointing to deleted/non-pipeline skill

Response:
- deterministic block with explicit missing items
- no silent fallback to unrelated skill

## Testing Strategy

### Unit Tests

- selector rejects fallback when stage default is configured but invalid
- selector rejects non-pipeline manual override in pipeline stages
- pipeline preflight returns missing list accurately

### Integration Tests

- missing required skill blocks stage before agent execution
- installing missing skills and refreshing status unblocks execution
- dev/review/fix stages resolve only their pipeline skill

### Regression Tests

- no UI entry point remains for arbitrary runtime skill selection
- no runtime path executes first_available non-pipeline fallback for pipeline stages

## Acceptance Criteria

1. Users cannot select arbitrary skills for pipeline execution.
2. Pipeline stages execute only with required pipeline skills.
3. Missing required pipeline skills always block execution.
4. Blocked state always includes navigation guidance to Skills page.
5. After manual installation in Skills page, pipeline can proceed without restart.

## Risks and Mitigations

Risk: first-run upgrade confusion due to new hard block.
Mitigation: clear blocking copy with exact missing list and direct navigation to Skills page.

Risk: backend-specific path mismatch.
Mitigation: centralized backend-aware required-skill path resolver and explicit status checks.

Risk: hidden legacy dependencies on scan APIs.
Mitigation: phased removal with compile-time and integration test coverage.
