# Agent Contracts

Read this file before dispatching implementers, task reviewers, fix agents, or the final reviewer.

## Implementer Contract

Provide:

- one task brief path as the requirements source of truth;
- short project context and interfaces inherited from completed tasks;
- working directory, allowed scope, and report-file path;
- an explicit model appropriate to task complexity.

Require the implementer to:

1. Ask before acting when requirements, dependencies, or architecture are unclear.
2. Implement exactly one task and avoid unrelated refactoring.
3. Follow RED-GREEN-REFACTOR when behavior changes: add a failing test, verify the expected failure, implement minimally, verify passing tests, then clean up.
4. Run focused tests while iterating and the appropriate broader checks before committing.
5. Self-review completeness, edge cases, naming, maintainability, scope, and test quality.
6. Commit its work and write a report containing:
   - status: `DONE`, `DONE_WITH_CONCERNS`, `NEEDS_CONTEXT`, or `BLOCKED`;
   - commit SHA and files changed;
   - implementation summary;
   - exact test commands and relevant results;
   - RED/GREEN evidence when TDD applies;
   - self-review findings and concerns.

The returned chat message should be short; durable detail belongs in the report file.

## Task Reviewer Contract

Provide:

- task brief path;
- verbatim global constraints relevant to the task;
- implementer report path;
- base and head SHAs;
- a review artifact containing commits, stat, and full diff.

Require a read-only review. The reviewer must not mutate the working tree, rerun broad test suites without a concrete doubt, or crawl unrelated code.

Required output:

```text
### Spec Compliance
- ✅ Spec compliant | ❌ Issues found
- ⚠️ Cannot verify from diff: ...

### Strengths
- Evidence-backed strengths with file:line references

### Issues
#### Critical
#### Important
#### Minor
- Each finding: file:line, problem, impact, and repair direction

### Assessment
Task quality: Approved | Needs fixes
Reasoning: ...
```

The reviewer must verify the diff rather than trusting the implementer's claims. It should run a focused test only when a specific unresolved doubt requires it.

## Fix-Agent Contract

Provide the complete Critical and Important findings for the current gate, the task brief, and the current report path.

Require the fixer to:

- address findings without expanding scope;
- run tests that directly cover every amended area;
- append commands and results to the existing report;
- commit fixes and return a short summary.

Do not split one review wave across multiple fixers unless the changes are isolated in separate worktrees and cannot conflict.

## Final Reviewer Contract

Provide the original plan or requirements, completed-task ledger, unresolved Minor list, merge-base SHA, head SHA, and whole-branch review artifact.

Require a read-only report covering:

- overall requirement completeness and deviations;
- cross-task interfaces and integration risks;
- architecture, error handling, performance, security, compatibility, and migrations;
- behavior-focused tests, missing edge cases, and production readiness;
- strengths and Critical, Important, and Minor findings with file:line evidence;
- verdict: `Ready to merge: Yes | No | With fixes`.

Final review is additional to per-task gates, never a substitute for them.

