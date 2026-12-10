# Handoff

Where the work stands, for whoever picks it up next. Keep it short and
current; history lives in git, pull requests and issues. AGENTS.md says when to
update it.

Last updated: 2026-12-07.

## Current state

- **M1 Skeleton & CI is done** and closed. Work now continues in the Claude
  project `clockwork_sim`, whose first session started from this file. M1
  covers:
  - repository skeleton, uv, Makefile, CI on Python 3.12 and 3.13;
  - dependency guard (`tests/stdlib_guard.py`): the core is stdlib-only;
  - Markdown lint (rumdl), PR template, CONTRIBUTING, AGENTS.md;
  - earlier docs verbatim in `docs/_incoming/`, earlier code on the orphan
    `legacy` branch;
  - Dependabot (weekly, grouped), security updates on;
  - Codex as second reviewer: tested on a pull request with planted defects,
    found 4 of 4 with no false positives (#18).
- **The prototype review is recorded** in `docs/prototype-review.md`: core
  bugs, trace and export issues, design suggestions, and docs-versus-code
  findings, each mapped to the milestone or issue that addresses it.
- No simulation code exists yet: `src/clockwork_sim/` holds only `__init__.py`.

## Direction

Decided before the rebuild started; ADRs and requirements build on these.

- **Rebuild strategy:** rewrite the kernel (context, clock, signal, module,
  scheduling, recorder) from scratch, since that is where the prototype's
  serious bugs were. Port the outer layers (trace, topology, exporters, viz
  bridge) module by module, fixing their known issues. Bring the TypeScript viz
  over as it is, once the export format is settled.
- **Goals, audience and non-goals** are in `docs/goals.md` (#32); everything
  else is judged against it.
- **Python as the semantic reference:** a successor in Rust or C# is expected
  later, as a separate project with its own goals (lowering models to RTL). The
  lasting products here are the docs, the ADRs and the tests, including a
  language-neutral conformance suite of expected traces that the successor
  must reproduce (#25).
- **Wooozard drives the requirements:** Clockwork is the foundation for
  Wooozard (CPU core pipeline modeling, paused until Clockwork is ready). Its
  needs from Clockwork are listed before the timing-model ADRs are frozen (#26).

## Next step

**M0 Goals & approach**, before any more docs or code. Its answers may change
what M2–M8 should be.

1. Done: goals, audience and non-goals in `docs/goals.md` (#32). Its
   differences from `docs/_incoming/` are listed there, for M2.
2. Issues #33–#35: hands-on evaluations of PyMTL3 and Konata, and the lessons
   from existing tools (SystemC, SystemVerilog, gem5, Chisel and others).
3. Issue #26: Wooozard's needs from Clockwork.
4. Issue #36: the way of working, with vertical slices so that something runs
   before earlier steps are polished; adjust the milestones to match.

After M0, the plan was **M2 Docs foundation** (curating `docs/_incoming/` into
`docs/`, applying `docs/prototype-review.md`) and then the timing-model ADRs
(M3); #36 decides whether that order stays.

## Open decisions

- **Timing model (M3):** write and retention rules (ADR-003 vs ADR-004 in the
  old docs), what a wire holds when undriven, who advances signals (ADR-009),
  the value contract (mutable payloads), single vs multiple clocks. Use high or
  extra-high effort for these.
- **#6:** do Signals validate values at runtime (type, width)?
- **#2:** what the `[export]` extra depends on; preferred: exporters on the
  standard library only.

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
