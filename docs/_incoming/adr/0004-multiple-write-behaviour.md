# ADR-004: Multiple Write Behaviour

**Status:** Accepted (future configuration option noted)
**Date:** 2025-01-09

## Context

What happens if a writer calls `write()` more than once in the same cycle?

## Decision

**Error on multiple writes.** A second `write()` within one cycle raises an
exception.

## Rationale

- **Catches bugs early** — multiple writes usually indicate a logic error.
- **Forces explicit intent** — the writer decides on a single value first.
- **Simpler reasoning** — one value per cycle, plus staging for latency.
- **Safety** — prevents accidental overwrites.

## Consequences

- Writers must settle on one value before calling `write()`.
- A value cannot be built up incrementally within a cycle.
- Clear error messages, and a clean separation of decision logic.

## Future Extension

A configuration option to allow override behaviour — last write wins — if use
cases emerge that require it.

## Alternatives Considered

**Override, last write wins.** Deferred: more permissive, but it hides
potential bugs. It can be added as a configuration option later.

<!-- SRC: wooozard/sim_infra/ADR.md ADR-004 -->
