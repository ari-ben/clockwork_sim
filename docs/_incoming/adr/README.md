# Architecture Decision Records

## 1. Status Vocabulary

| Status | Meaning |
| --- | --- |
| Proposed | Under discussion |
| Accepted | In force |
| Superseded | Replaced by a later ADR |
| Rejected | Considered and declined |

One record per file, named `NNNN-short-title.md`. A record is not edited once
accepted, except to change its status; a changed decision is a new record that
supersedes the old one. Where the original text named a mechanism that has
since been renamed, the record keeps its decision and notes the change in
place.

## 2. Template

```markdown
# ADR-NNNN: Title

**Status:**
**Date:**

## Context

## Decision

## Rationale

## Consequences

## Alternatives Considered
```

## 3. Index

| ADR | Title | Status |
| --- | --- | --- |
| [001](0001-modules-as-execution-units.md) | Modules as Execution Units | Accepted |
| [002](0002-signal-validity-semantics.md) | Signal Validity Semantics | Accepted |
| [003](0003-value-retention.md) | Value Retention Behaviour | Accepted |
| [004](0004-multiple-write-behaviour.md) | Multiple Write Behaviour | Accepted |
| [005](0005-cycle-tracking-mechanism.md) | Cycle Tracking Mechanism | Superseded |
| [006](0006-writer-and-reader-registration.md) | Writer and Reader Registration | Accepted |
| [007](0007-read-discipline.md) | Read Discipline | Accepted |
| [008](0008-event-driven-scheduling.md) | Event-Driven Scheduling | Rejected |
| [009](0009-orchestrator-owns-advancement.md) | Orchestrator Owns Signal Advancement | Accepted |
| [010](0010-signal-model-over-channel-model.md) | Signal Model over Channel Model | Accepted |
| [011](0011-no-transport-level-guarantees.md) | No Transport-Level Delivery Guarantees | Accepted |

Records 001-008 are dated 2025-01-09, carried over from the predecessor
project. Records 009 onward are decisions taken during the documentation
consolidation.

Note: `steps.md` refers to an "ADR-010 workaround" belonging to an earlier
Clockwork decision set that no longer exists. It is unrelated to record 010
here.
