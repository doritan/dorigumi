---
name: subagent-verified-development
description: Use when executing a written multi-task programming plan in the current session and the user wants subagents to implement the work with independent verification before completion.
---

# Subagent Verified Development

## Overview

Coordinate programming as a gated pipeline: a fresh implementer completes one task, an independent reviewer verifies that task, and only an approved task unlocks the next one. After all tasks pass, run a separate whole-branch review.

**Core principle:** fresh implementer per task + independent task gate + final branch gate.

Before dispatching any agent, read [references/agent-contracts.md](references/agent-contracts.md). It defines the required inputs and outputs for every role.

## Preconditions

1. Work from a written implementation plan with explicit tasks and acceptance criteria.
2. Use an isolated feature branch or worktree. Never begin on `main` or `master` without explicit user approval.
3. Scan the plan once for contradictions, shared-file conflicts, missing acceptance criteria, and dependencies. Batch genuine ambiguities into one question before implementation.
4. Create a durable progress ledger at `.codex/subagent-verified-development/progress.md`. On resume, trust the ledger and Git history rather than conversation memory.

If there is no executable plan, stop and create one first.

## Non-Negotiable Role Separation

| Role | Responsibility | Must not do |
|---|---|---|
| Controller | Prepare briefs, dispatch agents, resolve context, maintain ledger, enforce gates | Implement or silently repair task code |
| Implementer | Use TDD where applicable, implement one task, test, self-review, commit, report evidence | Review its own work as the independent gate |
| Task reviewer | Read-only verification of one task's requirements and code quality | Modify code or trust claims without checking the diff |
| Final reviewer | Read-only whole-branch integration and merge-readiness review | Replace the per-task reviews |

Implementation tasks run **sequentially**, even when they look independent. Parallel agents are allowed only for read-only investigations over disjoint problem domains. Do not let multiple implementers mutate the shared checkout concurrently.

## Per-Task Gate

For each task, complete this loop before starting the next task:

1. Record `BASE_SHA` before dispatch.
2. Extract a task brief containing the exact requirements, acceptance criteria, global constraints, relevant interfaces, allowed files, and verification commands. Give the implementer the brief path instead of the whole plan.
3. Dispatch a fresh implementer. Require one of these statuses:
   - `DONE`: implementation, tests, commit, and self-review complete.
   - `DONE_WITH_CONCERNS`: completed with named correctness or scope concerns.
   - `NEEDS_CONTEXT`: missing information; supply it and re-dispatch.
   - `BLOCKED`: change the conditions—add context, use a stronger model, split the task, or escalate a faulty plan.
4. Require the implementer report to include changed files, commit SHA, exact test commands, relevant output, and concerns. When TDD applies, require RED and GREEN evidence.
5. Generate a review artifact for `BASE_SHA..HEAD_SHA` containing commit list, diff stat, and full diff. Do not use `HEAD~1`; a task may contain multiple commits.
6. Dispatch an independent, read-only task reviewer with the brief, implementer report, global constraints, and review artifact.
7. Accept the task only when both verdicts are present:
   - **Spec compliance:** compliant, with any unverifiable cross-task items named.
   - **Task quality:** approved, with findings classified as Critical, Important, or Minor.
8. Send all Critical and Important findings to one fix agent. Require focused regression tests and append their evidence to the report.
9. Re-dispatch the same review gate after fixes. Repeat until spec compliance and task quality both pass.
10. Record Minor findings in the ledger for final-review triage. Mark the task complete with its commit range only after the gate is clean.

The controller must personally resolve every “cannot verify from diff” item before marking the task complete. A real gap re-enters the fix-and-review loop.

## Final Branch Gate

After every task is approved:

1. Generate one review artifact for `MERGE_BASE..HEAD`.
2. Dispatch the most capable appropriate reviewer to check overall requirements, cross-task integration, architecture, security, compatibility, documentation, and test sufficiency.
3. If findings exist, dispatch **one** fix agent with the complete findings list. Require tests covering every amended area.
4. Re-run the final review against the updated branch.
5. Independently run the repository's required full test, lint, typecheck, build, or formatting checks in the final workspace.
6. Declare completion only when the final review is merge-ready, required checks pass, and remaining risks are explicitly reported.

## Human Decision Points

Stop and ask the user when:

- the plan contradicts itself or a binding project instruction;
- a reviewer finding conflicts with an explicit plan requirement;
- implementation requires an unplanned architectural or public-API decision;
- the task needs broader permissions, destructive operations, deployment, or production changes;
- a blocker remains after adding context, changing model capability, and splitting the task.

Do not pause merely to ask whether to continue between ordinary tasks.

## Common Rationalizations

| Rationalization | Required response |
|---|---|
| “The tasks are independent, so parallel implementation is faster.” | Shared checkout and hidden integration risks make mutation unsafe; keep implementation sequential. |
| “The change is tiny and existing coverage is high.” | Tiny changes still require their own independent task gate. |
| “One combined review at the end is enough.” | Late review lets defects compound; review every task and the whole branch. |
| “The implementer tested and self-reviewed it.” | Self-review is evidence, not independent verification. |
| “The Important issue is basically non-blocking.” | Severity is a gate; fix and re-review before continuing. |
| “The fix is obvious, so no re-review is needed.” | A fix changes the diff; rerun covering tests and the same gate. |
| “The controller can patch this faster.” | Preserve role separation; dispatch a focused fix agent. |

## Red Flags

Stop the pipeline if any of these occur:

- multiple implementation agents are editing concurrently;
- the controller writes task code;
- a task begins before the previous task's gate is clean;
- a reviewer lacks the requirements, report, or complete diff range;
- either spec compliance or quality verdict is missing;
- Critical or Important findings remain open;
- a fix has no covering test evidence or no re-review;
- final approval relies only on agent summaries rather than repository verification.

