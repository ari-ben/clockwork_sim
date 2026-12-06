# ADR-010: Signal Model over Channel Model

**Status:** Accepted
**Date:** 2026-07-29

## Context

Two models of the transport layer existed side by side in the source material,
describing the same architectural position:

- **Channels** — broadcast, bounded queues with configurable depth,
  backpressure via separate reverse channels, per-reader independent buffering,
  channel bundles, multi-cycle latency via an internal deque.
- **Signals** — a single writer and multiple readers, shift-register latency,
  no queueing, no backpressure, no bundles.

## Decision

**Signals.** All transport is expressed in signal terms. Execution units are
modules, not units.

## Rationale

The channel model bundles transport with buffering policy. Separating them
keeps the transport primitive close to a wire, which is what the rest of the
timing model assumes, and leaves buffering to whatever holds it — a module's
own state.

## Consequences

- The channel-only capabilities have no transport support. See ADR-011.
- Queueing is a module concern: multi-entry buffering belongs to the structures
  that need it, not to the transport.
- Bundling returns later as an abstraction layer above signals rather than as a
  property of the transport.

<!-- SRC: worklog.md § 4 (A5); wooozard/sim_infra/README.md §§ 1-3, 7-8; wooozard/sim_infra/requirements.md § 3 -->
