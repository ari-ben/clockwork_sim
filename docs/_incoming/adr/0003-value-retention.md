# ADR-003: Value Retention Behaviour

**Status:** Accepted
**Date:** 2025-01-09

## Context

When a writer does not call `write()` during a cycle, what happens to the
signal's value?

## Decision

Signals **retain** their last written value.

```python
Cycle 0: write(42)  → value = 42 (visible next cycle)
Cycle 1: [no write] → value remains 42
Cycle 2: [no write] → value remains 42
Cycle 3: write(99)  → value becomes 99 (visible next cycle)
```

## Rationale

- **Matches hardware** — flip-flops hold state until overwritten.
- **Simpler semantics** — no special invalid state, no reset behaviour.
- **Predictable** — the value persists until explicitly changed.
- **Explicit control** — a writer that wants reset behaviour writes the initial
  value itself.

## Consequences

- Writers need not continuously rewrite the same value.
- Readers always see a defined value: the initial one, or the last written.
- No implicit state transitions.
- A clearer mental model: a signal is a storage element.
- A value may be overwritten before any reader has read it. Nothing detects or
  prevents this today; optional guards are future work.

## Alternatives Considered

**Reset to initial value** — the signal returns to its initial value in any
cycle where no write occurs.

Rejected: does not match flip-flop semantics; adds implicit behaviour; requires
tracking a "was written this cycle" flag; a more complex mental model; and it
forces writers to rewrite continuously merely to hold state.

<!-- SRC: wooozard/sim_infra/ADR.md ADR-003; worklog.md § 5.9 -->
