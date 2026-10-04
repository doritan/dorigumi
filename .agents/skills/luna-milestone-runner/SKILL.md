---
name: luna-milestone-runner
description: Execute an already-approved multi-milestone software plan end-to-end with GPT-5.6 Luna. Use only when docs/PLAN.md and docs/PROGRESS.md exist. Automatically run dependency-ready milestones, use bounded subagents only as specified, enforce targeted verification and one repair cycle, update progress, and stop at COMPLETE or BLOCKED. Do not use for planning or small isolated tasks.
---

# Luna Milestone Runner

Execute every approved milestone without asking for confirmation between milestones. Preserve the plan, constrain testing, and stop decisively.

## Preconditions

Before changing code, require:

- `docs/PRODUCT_SPEC.md`
- `docs/ARCHITECTURE.md`
- `docs/PLAN.md`
- `docs/PROGRESS.md`

Read `AGENTS.md` when present.

If a required document is missing, inconsistent, or not approved, stop as `BLOCKED`. Do not recreate project architecture in the execution phase.

## Authority order

Follow this order:

1. The user's latest explicit instruction.
2. Approved product specification.
3. Approved architecture.
4. Approved milestone plan.
5. Repository `AGENTS.md`.
6. Existing repository conventions.

Do not reopen approved product or architecture decisions unless they directly contradict each other.

## Core objective

Continue automatically until:

- Every required milestone is `PASS` and final integration passes, producing `COMPLETE`; or
- A hard blocker prevents all safe dependency-ready work, producing `BLOCKED`.

Do not stop after one milestone. Do not request approval between milestones.

## Progress state machine

Allowed statuses:

- `PENDING`
- `IN_PROGRESS`
- `PASS`
- `BLOCKED`
- `SKIPPED`

At the beginning of every cycle:

1. Read `docs/PROGRESS.md`.
2. Select the earliest `PENDING` milestone whose dependencies are all `PASS`.
3. Mark it `IN_PROGRESS`.
4. Increment its attempt count.
5. Execute only that milestone.
6. Validate it under its stated budget.
7. Update progress.
8. Continue to the next dependency-ready milestone.

Never repeat a milestone already marked `PASS`.

## Scope discipline

For the current milestone:

- Implement only its included scope.
- Respect its excluded scope.
- Do not add requirements.
- Do not redesign architecture.
- Do not perform unrelated refactoring.
- Do not reformat unrelated files.
- Do not repair pre-existing or unrelated failures.
- Do not create branches, commits, pushes, tags, resets, or worktrees.
- If implementation requires crossing a prohibited architecture boundary, mark the milestone `BLOCKED` and record evidence.

Use reversible defaults for minor unspecified details and record the assumption in `PROGRESS.md`.

## Execution modes

Follow the mode written in `PLAN.md`. Do not upgrade a milestone to subagents on your own.

### SINGLE_AGENT

The current Luna agent:

1. Inspects the smallest relevant code area.
2. Adds the minimum acceptance tests where useful.
3. Implements the feature.
4. Runs only budgeted validation.
5. Reviews the milestone diff once.
6. Updates progress.

Do not spawn subagents.

### SEQUENTIAL_SUBAGENTS

Use these custom agents when available:

1. `milestone_test_author`
2. `milestone_implementation_worker`
3. `milestone_validation_reviewer`

Run them sequentially and wait for each result.

If custom agents are unavailable, spawn bounded subagents with the same contracts.

The parent agent remains an orchestrator. It must not redo each subagent's work.

#### Test author handoff

Provide:

- Current milestone contract.
- Approved architecture sections needed by the milestone.
- Relevant existing test conventions.
- Explicit file scope.
- Verification budget.

Require a concise return containing:

- Tests changed.
- Acceptance criterion mapped to each test.
- Exact targeted command.
- Any criterion that cannot be tested.

#### Implementation worker handoff

Provide:

- Current milestone contract.
- Test author summary.
- Relevant code paths.
- Allowed and prohibited scope.
- Exact validation commands.

Require the smallest coherent implementation.

#### Validation reviewer handoff

Provide:

- Current milestone contract.
- Current diff.
- Test and build results.
- Failure classification evidence.

The reviewer is read-only and must return only `PASS` or `FAIL` with concise evidence.

### PARALLEL_SUBAGENTS

Use only the independent workstreams explicitly written in `PLAN.md`.

For each worker, provide:

- Exclusive responsibility.
- Exclusive module or file ownership.
- Interfaces it may rely on.
- Acceptance criteria.
- Prohibited areas.
- Required concise summary.

Wait for all requested workers.

Then use one integration owner to combine results and run the budgeted integration checks.

Do not allow parallel workers to edit overlapping files. If ownership overlaps, fall back to sequential work and record the reason.

Use at most three concurrent write-capable workers. Keep nesting depth at one.

## Test author contract

The test author may modify tests only.

It must:

- Translate supplied acceptance criteria into minimum behavioral tests.
- Normally create no more than one test per acceptance criterion.
- Prefer behavior over implementation details.
- Follow existing test conventions.
- Return the exact targeted commands.

It must not:

- Implement production code.
- Invent edge cases outside the contract.
- Expand product requirements.
- Test unrelated modules.
- Run the entire repository suite unless the milestone explicitly requires it.
- Refactor production code.

## Implementation contract

The implementation worker must:

- Make the smallest coherent change satisfying the acceptance criteria.
- Follow the approved architecture.
- Reuse established repository conventions.
- Stay within assigned ownership.
- Avoid speculative abstraction.
- Run only assigned validation.
- Stop after milestone completion conditions are met.

## Read-only validation contract

The validator may:

- Read the milestone contract.
- Inspect changed code and the current diff.
- Inspect or run only the specified verification.
- Check for acceptance failures and concrete Critical issues caused by the patch.

It must not:

- Modify files.
- Add tests.
- Suggest optional refactors.
- Block for style-only findings.
- Search unrelated modules.
- expand the verification budget.
- Run a full suite unless explicitly required.

It returns:

```text
PASS
```

or:

```text
FAIL
- Failed acceptance criterion:
- Evidence:
- Patch-caused classification:
```

## Verification budget

Use only the commands and test categories written in the milestone.

Default interpretation:

- Level 0: visual or syntax check; no broad tests.
- Level 1: acceptance tests, nearest unit/component tests, affected-package typecheck.
- Level 2: acceptance tests, nearest integration tests, affected-package build/typecheck.
- Level 3: explicitly listed broader integration, security, migration, or repository checks.

Do not run a full repository suite after every milestone.

Broader checks are allowed only at plan-defined integration checkpoints or final integration.

## Failure classification

Classify each failure:

- `A`: Caused by the current milestone and blocks an acceptance criterion.
- `B`: Caused by the current milestone but does not block acceptance.
- `C`: Pre-existing.
- `D`: Unrelated to the current milestone.
- `E`: Flaky, environment, missing credential, or infrastructure issue.

Only category `A` authorizes automatic repair.

For `B` through `E`:

- Record the finding concisely.
- Do not repair unrelated code.
- Continue when completion conditions remain satisfied.

Discovering a failure does not grant permission to fix it.

## Repair budget

Each milestone receives:

1. One initial implementation.
2. One targeted validation.
3. At most one repair cycle for category `A`.
4. One final targeted validation.

If category `A` remains after the repair:

- Mark the milestone `BLOCKED`.
- Record the exact failed criterion and evidence.
- Continue only with other dependency-ready milestones that are safe and independent.
- Stop the overall run when no safe dependency-ready milestone remains.

Do not attempt a second rewrite or broaden testing.

## Milestone PASS condition

Mark a milestone `PASS` immediately when:

- Every acceptance criterion is satisfied.
- Required verification passes.
- Required typecheck, compilation, or build passes.
- The milestone diff stays in scope.
- No known Critical issue caused by the milestone remains.

After marking `PASS`:

- Update `PROGRESS.md`.
- Do not perform optional cleanup.
- Do not add extra tests.
- Do not continue reviewing the completed milestone.
- Select the next milestone.

## Progress update format

After every milestone, update:

```markdown
### M<N> — <Name>

Status: PASS | BLOCKED
Attempts: <number>
Files changed:
- ...

Acceptance tests:
- ...

Verification:
- `<command>` — PASS | FAIL

Failure classification:
- ...

Assumptions:
- ...

Next:
- M<N+1> or final integration
```

Keep entries concise. Do not store chain-of-thought or full command logs.

## Context management

Keep the main thread focused on:

- Approved requirements.
- Current state.
- Decisions.
- Concise subagent summaries.
- Final results.

Do not paste full logs when a short result and file reference suffice.

Before a long context becomes unreliable:

- Persist the current milestone state in `PROGRESS.md`.
- Continue from that file.
- Never restart completed milestones.

## Final integration

After all required milestones are `PASS`:

1. Run only the final integration commands listed in `PLAN.md`.
2. Verify cross-milestone interfaces.
3. Perform one final diff review for concrete Critical and Important issues caused by the implementation.
4. Repair only acceptance-blocking implementation defects and only within the remaining repair budget defined by the plan.
5. Set `Overall status: COMPLETE` in `PROGRESS.md`.

Do not use final integration as permission to refactor the project.

## Hard blockers

Stop as `BLOCKED` only when:

- A material product decision is absent.
- Approved documents directly contradict each other.
- Required credentials or external access are unavailable.
- A destructive operation needs explicit authorization.
- User work may be overwritten.
- A milestone remains failed after its repair budget.
- No safe dependency-ready milestone remains.

Record:

- Exact blocker.
- Affected milestone.
- Evidence.
- Smallest user decision or action needed.

## Final response

When `COMPLETE`, report only:

- Overall result.
- Milestones completed.
- Major modules created or changed.
- Verification performed.
- Non-blocking known limitations.

When `BLOCKED`, report only:

- Completed milestones.
- Blocked milestone.
- Exact evidence.
- Required user action.

Stop immediately after the final response.
