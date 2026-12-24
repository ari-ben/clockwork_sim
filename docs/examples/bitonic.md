# Example: bitonic sorting network

*Planned.* No code exists yet. This page specifies the example that slice S1
builds (`docs/plans/s1.md`). The slice's last step updates this page to match
the code and removes this line.

*Outline.* Each section below says in one line what it will hold. The sections
are filled in by their own pull requests ("Reviewing documents" in
CONTRIBUTING.md).

## What a learner takes away

A fixed wiring of compare-and-swap units sorts any input; depth is latency; a
pipelined network holds one vector per stage.

## The network

Lanes, compare-and-swap (CAS) units, stages and phases, defined in plain words.

### Schedule

Which lanes each stage compares, and in which direction, with a table of sizes
and a worked 4-lane table.

### Form

The textbook form with descending units (chosen) and the all-ascending form
(decided against), each drawn at 8 lanes, and one vector worked through the
chosen form.

## Parameters

k of at least 1 gives 2^k lanes; tested at 4 and 8 lanes.

## Structure

Source, network > stages > CAS units, and sink, and which unit writes and reads
each set of lane signals. Ports and ids are left **Open:** for ADR 0002.

## Values

Plain integers, with initial value 0. The value range is left **Open:** for
ADR 0003.

## Behaviour over time

One stage per cycle, so a vector comes out sorted S cycles later; the idle
vector; the **single** and **repeated** stimulus patterns, with 4-lane cycle
tables.

## What the viewer shows

The lanes view and its generic drawing rules, with the lanes mock-up (chosen)
and the box grid (decided against). The swap highlight and stepping inside a
cycle are left **Open:**.

## How it is tested

The end-to-end checks at 4 and 8 lanes.

## Related networks

Odd-even mergesort (#54) and the all-ascending form.
