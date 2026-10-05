# Milestone Contract Reference

A runner-compatible milestone should contain:

```markdown
## M1 — Name

Status: PENDING
Dependencies: None
Execution mode: SINGLE_AGENT
Verification level: 1

### Result

A specific observable result.

### Included scope

- ...

### Excluded scope

- ...

### Acceptance criteria

1. ...
2. ...

### Expected ownership

- ...

### Agent contract

- ...

### Required verification

- `exact command when known`
- affected package typecheck

### Explicitly excluded verification

- full repository tests
- unrelated end-to-end suites

### Failure policy

Only patch-caused, acceptance-blocking failures authorize repair.

### Repair budget

One repair cycle.

### Completion condition

All criteria and required verification pass; stop immediately.
```

## Recommended checkpoints

Use broader integration checks only after a coherent group of milestones:

```text
M1 → M2 → M3 → Integration Checkpoint A
M4 → M5 → M6 → Final Integration
```

Milestones remain sequential by dependency. Parallelism belongs inside a milestone only when ownership is genuinely independent.
