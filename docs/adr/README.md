# Architecture Decision Records

An architecture decision record (ADR) states one decision on the simulation's
semantics or architecture, with its context, the alternatives considered and
why they were rejected. CONTRIBUTING.md says when one is needed: a decision
that sets semantics (timing, write and retention rules, advancement, clocks)
goes into an ADR, in its own pull request, before the code that implements it.

## Files and numbering

- One record per file, named `NNNN-short-title.md`, with four digits and a
  lowercase, hyphenated title. Its heading is `# ADR NNNN: Title`.
- Numbers start at 0001 and are never reused, also not for a rejected record.
- A new record starts as a copy of [template.md](template.md).
- The earlier prototype's records are background only. A record may name one as
  "prototype ADR-004", but never links to it.

## Status

| Status | Meaning |
| --- | --- |
| Proposed | Under discussion, in an open pull request |
| Accepted | In force |
| Rejected | Considered and declined; kept for its reasoning |
| Superseded by NNNN | Replaced by a later record |

- **Merging accepts.** A record is *Proposed* while its pull request is open.
  When the discussion has settled, the same pull request sets it to
  *Accepted*, with the date, and the maintainer merges it. One record takes
  one pull request.
- **A rejected proposal** is merged as *Rejected* only when its reasoning is
  worth keeping; otherwise the pull request is closed.
- **An accepted record is not edited**, except for a change of status and
  corrections that leave the meaning unchanged, such as a typo. A changed
  decision is a new record that supersedes the old one; the old one gets the
  status *Superseded by NNNN* and the new one says which record it supersedes.

## Required, free and open

A record's statements follow the three kinds in CONTRIBUTING.md, "Where things
live": a statement is required unless it starts with **Free:** or **Open:**.
Each record lists its free and open points in the section "Free and open
points", and every open point names the issue or later record that settles it.
An accepted record may keep open points; code does not choose for them.

## Index

| ADR | Title | Status |
| --- | --- | --- |
