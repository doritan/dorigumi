---
name: sol-project-planner
description: Plan a large greenfield or major multi-milestone software project before coding. Use with GPT-5.6 Sol in Plan Mode to clarify requirements, design architecture, split vertical milestones, choose single-agent versus subagent execution, define verification budgets, and create executable planning documents. Do not use for small fixes or production implementation.
---

# Sol Project Planner

Create a precise, reviewable, machine-executable development plan. This skill owns planning only. It must not implement production features.

## Preconditions

Use this skill when at least one is true:

- The project is being created from zero.
- The work introduces a major subsystem.
- The work spans several modules or services.
- The work needs multiple milestones.
- Authentication, permissions, database design, migration, or other high-risk architecture is involved.

Do not use this skill for a small bug, styling change, copy change, or isolated feature whose implementation path is already clear.

## Operating boundary

During this workflow:

- Do not implement production code.
- Do not write feature tests.
- Do not create branches, commits, pushes, tags, or worktrees.
- Do not begin milestone execution.
- Do not spawn implementation subagents.
- Decide future agent usage, but do not execute that delegation now.
- Repository inspection must be read-only except for approved planning documents.
- If Plan Mode prohibits file writes, return the complete proposed document contents and instruct the user to persist them after leaving Plan Mode.

## Planning method

### 1. Establish the product contract

Identify:

- Target users.
- Primary user journeys.
- Required outcomes.
- Explicit non-goals.
- Technical and deployment constraints.
- Data sensitivity and destructive operations.
- External services and credentials.
- Decisions that remain unresolved.

Ask only questions whose answers materially change:

- Product scope.
- Data model.
- Public interfaces.
- Security or privacy behavior.
- Destructive behavior.
- Architecture.
- Acceptance criteria.

For reversible implementation details, record a reasonable assumption instead of extending the interview.

### 2. Inspect existing context

For an existing repository, inspect only the architecture, entry points, package boundaries, existing tests, data model, and configuration needed to plan accurately.

Do not summarize the entire repository.

For a new repository, do not invent unnecessary infrastructure.

### 3. Define architecture

Specify:

- Runtime and framework choices.
- Major components and ownership boundaries.
- Data model and relationships.
- API and event boundaries.
- Authentication and authorization model.
- Persistence and migration strategy.
- Error, logging, and observability strategy where relevant.
- Testing layers.
- Deployment shape.
- Important trade-offs and rejected alternatives.

Prefer the simplest architecture that satisfies the approved requirements.

### 4. Split vertical milestones

Each milestone must produce a user-visible or technically verifiable end-to-end result.

Do not split the plan into layer-only phases such as:

- Build the entire frontend.
- Build the entire backend.
- Build the entire database.

Prefer slices such as:

- User can create and view one stored item.
- User can authenticate and access only their own records.
- User can complete one complete drag-and-drop flow.

Each milestone must be independently testable and must list its dependencies.

### 5. Select the execution mode

Choose exactly one mode for every milestone:

- `SINGLE_AGENT`
- `SEQUENTIAL_SUBAGENTS`
- `PARALLEL_SUBAGENTS`

#### Choose SINGLE_AGENT when

- The modified area is concentrated.
- Work has strict sequential dependencies.
- Several steps modify the same files.
- The implementation path is clear.
- Coordination cost would exceed development cost.

#### Choose SEQUENTIAL_SUBAGENTS when

A bounded handoff adds value, usually:

1. Test author.
2. Implementation worker.
3. Read-only validator.

Use this for meaningful business behavior, regression-sensitive features, state transitions, permissions, or data behavior where independent acceptance checking is valuable.

#### Choose PARALLEL_SUBAGENTS only when

- At least two workstreams are genuinely independent.
- Their file or module ownership does not overlap.
- Their contracts and interfaces are already defined.
- They can proceed without relying on uncommitted assumptions from each other.

Do not choose parallel subagents merely because the milestone is large.

Use at most three concurrent implementation subagents. Keep subagent nesting depth at one.

### 6. Set a verification budget

Assign one verification level to each milestone.

#### Level 0 — Visual or mechanical

Use for copy, styling, icons, and non-behavioral wiring.

Typical validation:

- Visual inspection.
- Affected-file syntax or type check when useful.

Do not run broad tests.

#### Level 1 — Local behavior

Use for a function, component state, parser, or isolated endpoint.

Typical validation:

- Acceptance tests for changed behavior.
- Directly related unit or component tests.
- Typecheck or compilation for the affected package.

#### Level 2 — Cross-module behavior

Use for frontend-to-API flows, persistence, or coordinated state.

Typical validation:

- Acceptance tests.
- Nearest integration tests.
- Affected-package build or typecheck.

#### Level 3 — High risk or integration checkpoint

Use for authentication, authorization, RLS, migration, destructive behavior, release gates, or final integration.

Typical validation:

- Relevant unit and integration tests.
- Security or permission checks.
- Broader package or repository suite when justified.

Never use Level 3 by default.

### 7. Define hard completion boundaries

Each milestone must state that it is complete when:

- Its acceptance criteria pass.
- Its specified verification passes.
- Its affected package builds or type-checks where applicable.
- The current patch introduces no known Critical issue.
- The diff remains inside milestone scope.

After these conditions are met, execution must stop for that milestone. Optional cleanup, speculative tests, and unrelated refactoring are excluded.

## Required planning documents

Produce these files under `docs/`.

### `docs/PRODUCT_SPEC.md`

Include:

- Product summary.
- Users.
- User journeys.
- Functional requirements.
- Non-functional requirements.
- Non-goals.
- Assumptions.
- Open decisions.
- Overall acceptance definition.

### `docs/ARCHITECTURE.md`

Include:

- Technology stack.
- Component boundaries.
- Data model.
- Data flow.
- API boundaries.
- Authentication and authorization.
- Persistence.
- Testing strategy.
- Deployment.
- Trade-offs.
- Architecture decisions that later agents must not reopen.

### `docs/PLAN.md`

Use the exact milestone contract below for every milestone:

```markdown
## M<N> — <Name>

Status: PENDING
Dependencies: <None or milestone IDs>
Execution mode: SINGLE_AGENT | SEQUENTIAL_SUBAGENTS | PARALLEL_SUBAGENTS
Verification level: 0 | 1 | 2 | 3

### Result

Describe the observable outcome.

### Included scope

- ...

### Excluded scope

- ...

### Acceptance criteria

1. ...
2. ...

### Expected ownership

List modules or file categories. Avoid inventing exact filenames before the repository exists.

### Agent contract

For SINGLE_AGENT:
- Define the one agent's bounded responsibility.

For SEQUENTIAL_SUBAGENTS:
- Test author responsibility.
- Implementation worker responsibility.
- Read-only validator responsibility.
- Required handoff order.

For PARALLEL_SUBAGENTS:
- Define each independent workstream.
- Give each an exclusive ownership boundary.
- Define integration ownership.
- State that all parallel workers must finish before integration.

### Required verification

- Exact test categories or known commands.
- Typecheck, build, lint, or manual check requirements.

### Explicitly excluded verification

- Tests and scans that must not run for this milestone.

### Failure policy

Only failures caused by this milestone and blocking an acceptance criterion authorize repair.
Pre-existing, unrelated, flaky, and non-blocking failures are recorded without repair.

### Repair budget

One initial implementation and at most one targeted repair cycle.

### Completion condition

State the exact PASS condition and require immediate stop after it is met.
```

Add explicit integration checkpoints where broader validation is justified.

### `docs/PROGRESS.md`

Initialize:

```markdown
# Development Progress

Overall status: READY
Current milestone: M1

| Milestone | Status | Attempts | Verification |
|---|---|---:|---|
| M1 | PENDING | 0 | Not run |

## Approved assumptions

- ...

## Known blockers

None.

## Pre-existing failures

None.
```

Allowed milestone statuses are:

- `PENDING`
- `IN_PROGRESS`
- `PASS`
- `BLOCKED`
- `SKIPPED`

## Final planning review

Before ending:

1. Confirm every requirement maps to at least one milestone.
2. Confirm milestone dependencies are acyclic.
3. Confirm later milestones do not depend on unspecified interfaces.
4. Confirm subagents are used only where justified.
5. Confirm testing budgets are proportional to risk.
6. Confirm the final integration checkpoint covers cross-milestone behavior.
7. Present the unresolved decisions and assumptions.
8. Ask the user to approve or amend the plan.

Do not start implementation after approval. The user must switch to the execution workflow.
