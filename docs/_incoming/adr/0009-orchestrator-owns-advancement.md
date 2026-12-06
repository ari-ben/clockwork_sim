# ADR-009: Orchestrator Owns Signal Advancement

**Status:** Accepted — not yet implemented
**Date:** 2026-07-29
**Supersedes:** ADR-005

## Context

`Clock.tick()` both advances registered signals and increments the cycle
counter. Once wired signals also need advancing — by the orchestrator, between
topological levels — the same concern is split across two actors.

## Decision

The **orchestrator owns all advancement**. The `Clock` is reduced to a time
source and domain identity.

The cycle proceeds as follows:

1. For each topological level: execute the modules in that level, then advance
   the latency-0 signals driven by it.
2. After all levels: advance the signals of latency ≥ 1.
3. Increment the cycle counter.

## Rationale

- One actor owns advancement, so the ordering of the two kinds of advancement
  is explicit and visible in one place.
- Wired advancement is inherently interleaved with module execution and cannot
  live in a per-cycle clock call.

## Implementation Status

Decided, not built. `Clock.tick()` advances registered signals today, walking
the advancer list its signals registered with it, and `Simulation.run_cycle()`
runs the orchestrator and then ticks every clock. Wired signals are not advanced
at all — they are given no advancer, and a wired read returns the staged value
directly.

## Consequences

- ADR-005 is superseded.
- `Clock` no longer drives signals; it supplies time and domain identity.
- Whether the unforgeable `_Advancer` token survives, with the orchestrator as
  its holder, is an open question — its discovery purpose disappears once the
  orchestrator knows which signals exist, and the orchestrator is a trusted
  actor at the privilege level the clock previously had.

<!-- SRC: steps.md Step 2, Step 4; worklog.md § 4 (B2), § 6 (B2.1) -->
