# ADR-006: Writer and Reader Registration

**Status:** Accepted (implementation details deferred)
**Date:** 2025-01-09

## Context

For debugging, logging and error messages, we want to know which modules write
and read each signal.

## Decision

**Modules are registered** when they obtain a writer or reader port interface.
The owning module is supplied at the point the port is created, so that later
output can attribute access:

```text
"ModuleA wrote 42 at cycle 10"
"ModuleB read 42 at cycle 11"
```

## Rationale

- Supports the stated priority that visibility, logging and debugging matter.
- Enables clear error messages.
- Tracks dataflow for analysis.
- Minimal overhead — registration happens once, at initialization.

## Consequences

- A signal tracks the identities of its writer and readers.
- Error messages can include module names.
- Dataflow diagrams can be generated.
- Logging can show detailed access patterns.

## Implementation Details

Deferred. Candidates: a module reference plus a port name, hierarchical paths,
explicit validated string names, or a central registry.

<!-- SRC: wooozard/sim_infra/ADR.md ADR-006 -->
