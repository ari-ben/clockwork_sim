# ADR-002: Signal Validity Semantics

**Status:** Accepted
**Date:** 2025-01-09

## Context

Hardware protocols often pair a data signal with valid and ready control
signals. Two approaches were considered: a validity flag built into the signal,
or separate signal instances for data and control.

## Decision

Valid, ready and other control signals are **separate `Signal` instances**.
They are not built into data signals.

```python
data_sig = Signal(latency=1, initial=0, clock=clk)
valid_sig = Signal(latency=1, initial=False, clock=clk)

# Writer:
data_sig.write(42)
valid_sig.write(True)

# Reader:
if valid_sig.read():
    val = data_sig.read()
```

## Rationale

- **Flexibility** — not all signals need validity semantics.
- **Clarity** — two concepts means two signals.
- **Composability** — wrappers can be built on top if needed.
- **Matches hardware** — valid and ready are separate wires in RTL.

## Consequences

- Writers manage valid semantics explicitly, via separate signals.
- More signals to manage, but a clearer separation of concerns.
- Convenience wrappers can be added later if common patterns emerge.

## Alternatives Considered

**Built-in valid flag** — `Signal(..., has_valid=True)`, with
`write(42, valid=True)` and `val, is_valid = sig.read()`.

Rejected: less flexible, since every signal then carries validity overhead;
couples data to control; a more complex API; and it does not match hardware,
where valid is a separate wire.

**Wrapper class** — a `ValidatedSignal` holding a data signal and a valid
signal, with a combined `write(value, valid)`.

Deferred: it can be built on top of separate signals if a common pattern
emerges, and users can write their own in the meantime. This is the direct
ancestor of the planned bundling layer.

<!-- SRC: wooozard/sim_infra/ADR.md ADR-002; worklog.md § 4 (A4), § 5.9 -->
