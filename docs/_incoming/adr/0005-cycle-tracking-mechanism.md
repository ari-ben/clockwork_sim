# ADR-005: Cycle Tracking Mechanism

**Status:** Superseded by ADR-009
**Date:** 2025-01-09

## Context

Signals need to know when to advance from one cycle to the next, moving staged
values into current values. Three approaches were considered: an explicit
`cycle()` call per signal, a clock domain driving its signals, or a global
orchestrator tracking everything.

## Decision

**Clock domain drives signals.** Signals register with a `Clock` object at
initialization, and `clock.tick()` advances all registered signals.

```python
clock = Clock()
sig1 = Signal(latency=1, initial=0, clock=clock)

while not done:
    for module in topo_sorted_modules:
        module.compute()
    clock.tick()
```

## Rationale

- Centralized time management — one call advances everything.
- Scales without tracking individual signals in the main loop.
- Matches hardware, where the clock drives registers.
- Clean separation: the clock manages time, modules compute.
- Extensible to multiple clock domains later.

## Consequences

- A `Clock` class is required.
- Signals are coupled to a clock, though minimally.
- Clear ownership: the clock owns time, the signal owns state.

## Alternatives Considered

**Explicit `signal.cycle()` per signal.** Rejected: requires tracking all
signals globally, is error-prone — one forgotten signal produces subtle bugs —
and scales badly.

**Global orchestrator.** Deferred at the time: more centralized control but
heavier infrastructure; the clock was judged a sufficient abstraction.

**Event-driven scheduling**, as in SystemC. Rejected: hidden control flow,
callback-based, complex infrastructure, and in conflict with the stated
priorities of clarity, readability, visibility, logging and debugging. See
ADR-008.

## Supersession

This record no longer holds. The **orchestrator** advances signals, not the
clock, and the `Clock` is reduced to a time source and domain identity. The
deferred second alternative above is what was eventually adopted.

See ADR-009.

<!-- SRC: wooozard/sim_infra/ADR.md ADR-005; worklog.md § 4 (B2) -->
