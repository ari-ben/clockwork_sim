# ADR-001: Modules as Execution Units

**Status:** Accepted (refinement option noted)
**Date:** 2025-01-09

## Context

We need to decide the granularity of execution nodes for topological ordering
in cycle-accurate simulation. Two models were considered:

1. Module as execution unit — one entry point per module.
2. Process as execution unit — multiple registered processes per module.

## Decision

The **module is the execution unit**, with a single `process()` method per
module. All modules are called every cycle in topologically sorted order, where
the sort is based on latency-0 signal connections between modules. Modules hold
internal state and may be of arbitrary complexity.

*Changed since the original record: the entry point was named `compute()`.*

## Rationale

- Simple, clear execution model — one entry point per module.
- The module decides its own internal structure.
- Lower infrastructure complexity, sufficient for the initial use cases.

## Consequences

Accepted trade-offs:

- Organisational hierarchy is somewhat coupled to dataflow.
- Less fine-grained control over combinational blocks within a module.
- A module may need splitting if timing requires it.

Benefits:

- Clear execution model, minimal infrastructure, easy to debug.

## Alternatives Considered

**Process-based model.** Separate the module hierarchy (organisation) from
processes (execution nodes), allow multiple registered processes per module,
and run the topological sort over processes rather than modules. This requires
a process registration API and tracking of process-to-signal dependencies.

Gain: full decoupling of organisation from dataflow, and finer control.
Cost: substantially heavier infrastructure.

## Comparison to Existing Systems

- SystemC uses a process-based model (`SC_METHOD`, `SC_THREAD`) with
  event-driven scheduling.
- Gem5 uses a module-based model with one main method, typically `tick()`.
- Our choice follows Gem5, because of the explicit orchestration model.

## Review Trigger

If modules are being split for timing reasons rather than logical ones,
revisit the process-based model.

<!-- SRC: wooozard/sim_infra/ADR.md ADR-001; worklog.md § 4 (B1) -->
