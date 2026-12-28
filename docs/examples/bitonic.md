# Example: bitonic sorting network

*Planned.* No code exists yet. This page specifies the example that slice S1
builds (`docs/plans/s1.md`). The slice's last step updates this page to match
the code and removes this line.

*Outline.* Each section below says in one line what it will hold. The sections
are filled in by their own pull requests ("Reviewing documents" in
CONTRIBUTING.md).

## What a learner takes away

- A sorting network is a fixed wiring of compare-and-swap units. The same
  units compare the same lanes whatever the input, so the topology alone sorts
  any input.
- Depth is latency. A network of 2^k lanes has k(k+1)/2 stages, and with one
  stage per cycle a vector takes that many cycles to come out sorted.
- A pipelined network holds one vector per stage. A new vector can enter every
  cycle, and vectors in flight do not interfere.

## The network

The network sorts n = 2^k integer values, one per *lane*. Lanes are numbered 0
to n - 1, and the output is sorted ascending: lane 0 gets the smallest value.

A *compare-and-swap unit* (CAS) reads the values of two lanes, a lower lane and
a higher one. It writes the smaller value to one of them and the larger value
to the other. An *ascending* CAS writes the smaller value to the lower lane; a
*descending* CAS writes it to the higher lane.

A *stage* is a column of n/2 CAS units that together cover every lane exactly
once.

| k | Lanes, n = 2^k | Stages, k(k+1)/2 | CAS units per stage, n/2 | CAS units in all, n/2 · k(k+1)/2 |
| --- | --- | --- | --- | --- |
| 1 | 2 | 1 | 1 | 1 |
| 2 | 4 | 3 | 2 | 6 |
| 3 | 8 | 6 | 4 | 24 |
| 4 | 16 | 10 | 8 | 80 |

Which lanes a stage pairs, and in which direction, is up to the stage. The two
stages below are both valid stages of 8 lanes, though neither is from the
bitonic network:

![Two stages of 8 lanes, each in its own coloured column, each with four CAS
arrows that together cover every lane once.](bitonic-8-stage.svg)

The number of stages, k(k+1)/2, comes from the phases. A *phase* is a run of
stages, and the network has k of them. Phase p takes pairs of sorted runs of
length 2^(p-1), sorted in opposite directions (together, a *bitonic*
sequence), and turns them into sorted runs of length 2^p, again in alternating
directions. Phase p has p stages, so the k phases give 1 + 2 + ... + k =
k(k+1)/2 stages. The last phase leaves one ascending run.

### Schedule

For phase p = 1, ..., k, and within it for step q = p, p - 1, ..., 1, there is
one stage. In that stage, for every lane i whose bit q - 1 is 0, a CAS compares
lane i with lane i + 2^(q-1). It is ascending if bit p of i is 0, and
descending otherwise. Bits are numbered from 0, the least significant. In the
last phase every CAS is ascending.

Within a stage, CAS units are numbered from 0 in the order of their lower lane.

The 4-lane network, with one vector worked through it:

| Stage | Phase, step | CAS units (lower, higher, direction) | Lanes 0-3 after it |
| --- | --- | --- | --- |
| input | | | 7, 3, 2, 9 |
| 1 | 1, 1 | (0, 1, asc), (2, 3, desc) | 3, 7, 9, 2 |
| 2 | 2, 2 | (0, 2, asc), (1, 3, asc) | 3, 2, 9, 7 |
| 3 | 2, 1 | (0, 1, asc), (2, 3, asc) | 2, 3, 7, 9 |

### Form

The example uses the textbook form described above, with ascending and
descending CAS units. The diagrams use the textbook notation: lanes run left to
right, and each CAS is an arrow between its two lanes, pointing at the lane that
receives the larger value. They explain the network; the viewer draws it with
boxes for units (see "What the viewer shows").

**This is what we go with:**

![The 8-lane bitonic network in textbook form: six stages in three phases.
Blue arrows point down (ascending), red arrows point up
(descending).](bitonic-8-textbook.svg)

The same network with one vector, 5 2 7 3 8 1 6 4, worked through it. The boxes
show the value on each lane between stages:

![The vector 5 2 7 3 8 1 6 4 passing through the six stages of the 8-lane
network and leaving as 1 2 3 4 5 6 7 8.](bitonic-8-example.svg)

At 16 lanes, the pattern is easier to see. In each phase, the ascending and
descending blocks double in size, and the first stage of each phase spans
twice as many lanes as before:

![The 16-lane bitonic network in textbook form: ten stages in four phases,
with ascending and descending blocks of 2, 4 and 8 lanes, and one ascending
block of 16 in the last phase.](bitonic-16-textbook.svg)

**This was decided against:** the all-ascending form. Every CAS is ascending;
instead, the first step of each phase compares lane i with its mirror in its
block of 2^p lanes. It sorts the same inputs with the same number of stages and
units, but the bitonic sequences are hidden in the wiring. The textbook form is
the one most references draw, and its CAS direction is visible.

![The 8-lane bitonic network in the all-ascending form: all arrows point down,
and the first stage of each phase pairs mirrored
lanes.](bitonic-8-all-ascending.svg)

## Parameters

- **k**, an integer of at least 1, giving n = 2^k lanes. A k below 1 is an
  error when the network is built.
- **Free:** the largest k supported.
- The end-to-end test runs k = 2, 3 and 4 (4, 8 and 16 lanes). At 16 lanes the
  pattern is easiest to see: the ascending and descending blocks double in size
  from one phase to the next (see "Form").

## Structure

Everything in the model is a unit:

- a **source**, which writes the n input lanes every cycle;
- the **network**, which holds the k **phase** units; phase p holds p
  **stage** units, and each stage holds n/2 **CAS** units;
- a **sink**, which reads the n output lanes every cycle and writes nothing.

Units are named by their place in the hierarchy. Phases are numbered from 1,
stages from 1 within their phase, and CAS units from 0 within their stage, in
the order of their lower lane. So *stage 2.1* is the first stage of phase 2,
and *CAS 2.1.0* is the first CAS of that stage. Where only the order through
the network matters, as in the tables on this page, stages are also numbered 1
to S in that order: stage 2.1 of the 4-lane network is its stage 2.

![The 4-lane example: a source, a network holding phase 1 (stage 1.1) and
phase 2 (stages 2.1 and 2.2), each stage holding two CAS units, and a
sink.](bitonic-4-structure.svg)

The diagram shows only which unit holds which. It is not how the viewer draws
the network: there, each lane stays a straight row, and each CAS is a box
stretched between its two lanes, like the vertical connectors in the textbook
diagrams above (see "What the viewer shows").

Lane signals connect the units. There are S + 1 sets of n lane signals, where
S = k(k+1)/2 is the number of stages:

| Lane signals | Written by | Read by |
| --- | --- | --- |
| set 0, the network's inputs | the source | the CAS units of stage 1 |
| set s, for 1 <= s < S | the CAS units of stage s | the CAS units of stage s + 1 |
| set S, the network's outputs | the CAS units of stage S | the sink |

Each lane signal has exactly one writer: the source, for set 0, or else the CAS
of its stage that covers the lane.

- **Open:** how signals reach the units inside the network, phases and stages,
  which ports each unit has, whether the network, phase and stage units do
  anything beyond holding their children, and the ids of units and signals.
  ADR 0002 decides these, following the hierarchy decision in
  `docs/plans/s1.md`. The names on this page are for reading only.

## Values

- Lane values are integers. The network sorts the values themselves; nothing
  else is attached to a value.
- Every lane signal has the initial value 0.
- **Open:** the range of values, and whether a signal checks it. ADR 0003
  decides this (#6).

## Behaviour over time

One stage per cycle, so a vector comes out sorted S cycles later; the idle
vector; the **single** and **repeated** stimulus patterns, with 4-lane cycle
tables.

## What the viewer shows

The lanes view and its generic drawing rules, with the lanes mock-up (chosen)
and the box grid (decided against). The swap highlight and stepping inside a
cycle are left **Open:**.

## How it is tested

The end-to-end checks at 4, 8 and 16 lanes.

## Related networks

Odd-even mergesort (#54) and the all-ascending form.
