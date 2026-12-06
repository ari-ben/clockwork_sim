# ADR-007: Read Discipline

**Status:** Accepted (alternatives noted)
**Date:** 2025-01-09

## Context

Should the number of times a reader may call `read()` in a cycle be
restricted?

## Decision

**Readers may call `read()` zero or more times per cycle.** There are no
restrictions. The number of accesses per reader may be tracked and logged.

## Rationale

- **Most flexible** — supports complex module logic.
- **Matches hardware** — a wire can be sampled many times.
- **No artificial restrictions** — the module decides how to use its signals.
- **Simple implementation** — no per-reader state tracking is required.

## Consequences

- A signal sampled repeatedly in one cycle always returns the same value.
- No warning is produced if a signal is never read.
- A module can read a signal for debugging without consuming the value.
- Complex control flow with multiple conditional reads is supported.

## Alternatives Considered

**At most once.** Deferred: too restrictive where a value is needed in several
places; it forces caching in local variables.

**At least once.** Deferred: useful for detecting dead signals, but adds
enforcement overhead. Could become an optional analysis tool.

**Exactly once.** Deferred: very strict, and would require significant
restructuring of module logic. Not necessary for correctness.

## Future Work

Optional analysis modes: warn when a signal is never read (dead code
detection), warn when a signal is read many times (inefficiency detection), and
per-reader read-pattern statistics.

<!-- SRC: wooozard/sim_infra/ADR.md ADR-007 -->
