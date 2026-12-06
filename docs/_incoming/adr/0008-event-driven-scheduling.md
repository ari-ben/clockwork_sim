# ADR-008: Event-Driven Scheduling

**Status:** Rejected
**Date:** 2025-01-09

## Context

SystemC and Verilog simulators use event-driven scheduling with automatic
propagation. Should we?

## Decision

**Rejected.** Use explicit topological ordering instead.

## Rationale

Event-driven scheduling conflicts with the stated design priorities — clarity,
readability, visibility, logging and debugging matter; performance matters
less. Specifically:

- **Hidden control flow** — hard to trace which module triggered which
  execution.
- **Callback-based** — less intuitive than explicit calls.
- **Complex infrastructure** — event queue, delta cycles, sensitivity lists.
- **Harder debugging** — stack traces through an event queue are opaque.
- **Non-deterministic ordering** — event ordering can be ambiguous.

Our approach is explicit topological ordering computed once at initialization,
with modules called in a clear, deterministic order, a simple main loop, and
execution that can be stepped through in a debugger.

## Comparison

- SystemC and Verilog: event-driven, for automatic propagation.
- Gem5: an explicit event queue, but with timestamps.
- Ours: explicit ordering without events.

## When Event-Driven Would Make Sense

Performance optimization where only changed values are recomputed; sparse
activity with many idle modules; asynchronous systems. None of these applies:
our priority is clarity over performance, and cycle-accurate synchronous
simulation updates everything every cycle.

<!-- SRC: wooozard/sim_infra/ADR.md ADR-008 -->
