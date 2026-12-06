# ADR-011: No Transport-Level Delivery Guarantees

**Status:** Accepted
**Date:** 2026-07-29

## Context

The superseded channel model carried three delivery guarantees: lossless
delivery, in which no item could be dropped or overwritten before consumption;
stall handling, in which a producer could not lose data when a consumer could
not accept it; and broadcast backpressure, in which each reader had independent
buffering so that one stalled reader could not block another.

The signal model provides none of these. ADR-003 has a writer overwriting on
the next cycle, and ADR-007 permits a reader never to read at all.

## Decision

**A signal provides no delivery guarantees and no protection.** A value may be
overwritten before any reader has read it, and a reader may miss a value
entirely. This is the current state, stated as such rather than as a permanent
position.

## Rationale

A signal models a wire. Losing a value that nobody sampled is what a wire does,
and adding protection at the transport level would apply it uniformly to
signals whose roles differ.

## Consequences

- A module that must not lose data provides that itself.
- Backpressure signalling still works, as a signal in the reverse direction —
  consistent with ADR-002.
- Protection returns later in two forms: **optional guards** on an individual
  signal, and **guarded logical constraints** on an interface bundle. Both are
  deferred; the appropriate guard depends on the role of the signal, so the set
  is to be settled when the bundling layer is designed.

<!-- SRC: worklog.md § 4 (A5.1), § 5.9; wooozard/sim_infra/README.md §§ 2-3 -->
