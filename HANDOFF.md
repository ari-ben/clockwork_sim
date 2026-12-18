# Handoff

Where the work stands, for whoever picks it up next. Keep it short and
current; history lives in git, pull requests and issues. AGENTS.md says when to
update it.

Last updated: 2026-12-15.

## Current state

- **M1 Skeleton & CI is done**: repository skeleton, uv, Makefile, CI on
  Python 3.12 and 3.13, the stdlib-only dependency guard, Markdown lint, PR
  template, Dependabot, and Codex as second reviewer (#18).
- **M0 Goals & approach is done**:
  - goals, audience and non-goals are in `docs/goals.md` (#32);
  - the way of working is in CONTRIBUTING.md, "Working in slices" (#36);
  - the tool evaluations (#33–#35) and the larger model's needs from
    Clockwork (#26) are deferred: in the backlog, labelled `deferred`.
- **The prototype review is recorded** in `docs/prototype-review.md`. Its
  milestone column still names M2–M8; each finding is handled by the slice
  that builds the code concerned.
- No simulation code exists yet: `src/clockwork_sim/` holds only `__init__.py`.

## Direction

- **Rebuild strategy:** rewrite the kernel (context, clock, signal, module,
  scheduling, recorder) from scratch, since that is where the prototype's
  serious bugs were. Port the outer layers module by module, fixing their known
  issues. The viewer is new; the legacy TypeScript viz is checked for parts
  worth borrowing (#44).
- **Goals, audience and non-goals** are in `docs/goals.md`; everything else is
  judged against it.
- **Python as the semantic reference:** a successor in Rust or C# is expected
  later, as a separate project with its own goals. The lasting products here
  are the docs, the ADRs and the tests, including a language-neutral
  conformance suite of expected traces (#25).
- **Slices, not layers:** the layer milestones M2–M8 are replaced by six
  slices, each built around flagship examples. The milestone descriptions
  hold their scope:
  1. S1 Bitonic sorting network
  2. S2 Latency pipeline and expression evaluator
  3. S3 Flow control: stall policies, FIFO, choking arbiter
  4. S4 Register renamer
  5. S5 RISC pipeline
  6. S6 Generic CGRA, from public sources only
- **Visualization:** Python computes the geometry (placement and routing) and
  writes it, with the structure and the run, into a language-neutral recording
  that the viewer only draws. Placement comes from layout policies an example
  declares (grid, chain, mesh); general automatic layout is a side track that no
  slice waits on. Proposed in S1, decided there in an ADR.

## Next step

**S1 Bitonic sorting network**, following its plan in `docs/plans/s1.md`.
Its open issues are in the milestone of the same name, and the plan names
the step that handles each: #4, #6, #8, #25, #27, #43 and #44.

The ADR process is in place (`docs/adr/`), and the example is specified in
`docs/examples/bitonic.md`. The big picture comes before the ADRs: next are
the S1 requirements, then an architecture overview. Each ADR is then followed
by the code that implements it.

## Open decisions

- **Timing model:** write and retention rules, what a wire holds when
  undriven, who advances signals, the value contract (mutable payloads). Each
  slice decides in ADRs what its examples exercise, strict first; S3 meets most
  of these.
- **Recording format:** JSON with a JSON Schema as the contract is proposed;
  stable hierarchical ids for every element; layout overrides in a sidecar
  file. Decided in S1 (#43).
- **#6:** do Signals validate values at runtime (type, width)? S1.
- **#2:** what the `[export]` extra depends on; preferred: exporters on the
  standard library only. S2.

## Practical notes for Claude sessions

- Claude acts on GitHub as `ari-ben-machines`, a collaborator with Write
  access; the maintainer is `ari-ben`, the sole code owner
  (`.github/CODEOWNERS`). `main` requires a code owner's approval and
  dismisses approvals on a new push, so a pull request merges only after
  `ari-ben` approves its latest commit.
- Open pull requests and issues through the REST API (`gh api`); bot commands
  in anything Claude posts (`@codex`, `@dependabot`) are filtered and do not
  run, so the maintainer triggers them.
- Claude cannot delete branches. Merged branches are deleted automatically;
  closed, unmerged ones are deleted by the maintainer.
- When a Dependabot pull request falls behind `main`, update it with
  `gh api -X PUT repos/ari-ben/clockwork_sim/pulls/<n>/update-branch`.
- Before committing, check that the staged files are exactly the intended
  ones (`git status --short`).
- Claude is not notified of reactions or issue comments. To see whether an
  issue's description has the maintainer's 👍 (see "Issues and milestones" in
  CONTRIBUTING.md), read `gh api repos/ari-ben/clockwork_sim/issues/<n>/reactions`.
