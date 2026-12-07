# Handoff

Where the work stands, for whoever picks it up next. Keep it short and
current; history lives in git, pull requests and issues. AGENTS.md says when to
update it.

Last updated: 2026-12-06.

## Current state

- **M1 Skeleton & CI is done** apart from #12 (this note and the move to the
  Claude project `clockwork_sim`):
  - repository skeleton, uv, Makefile, CI on Python 3.12 and 3.13;
  - dependency guard (`tests/stdlib_guard.py`): the core is stdlib-only;
  - Markdown lint (rumdl), PR template, CONTRIBUTING, AGENTS.md;
  - earlier docs verbatim in `docs/_incoming/`, earlier code on the orphan
    `legacy` branch;
  - Dependabot (weekly, grouped), security updates on;
  - Codex as second reviewer: tested on a pull request with planted defects,
    found 4 of 4 with no false positives (#18).
- No simulation code exists yet: `src/clockwork_sim/` holds only `__init__.py`.

## Next step

**#21: record the prototype review** in the repository. Then **M2 Docs
foundation:** curate requirements and glossary from
`docs/_incoming/` into `docs/`, one section per pull request, applying the
prototype review's corrections. Then architecture, then the timing-model ADRs
(M3).

## Open decisions

- **Timing model (M3):** write and retention rules (ADR-003 vs ADR-004 in the
  old docs), what a wire holds when undriven, who advances signals (ADR-009),
  the value contract (mutable payloads), single vs multiple clocks. Use high or
  extra-high effort for these.
- **#6:** do Signals validate values at runtime (type, width)?
- **#2:** what the `[export]` extra depends on; preferred: exporters on the
  standard library only.

## Gaps

- **The prototype review is not in the repository yet.** It was done in the
  Claude chat that set up this repository: the core bugs found by running
  probes against the old code, and the doc-versus-code mismatches. M2 and the
  port depend on it, so it needs recording first: #21.

## Practical notes for Claude sessions

- Open pull requests and issues through the REST API (`gh api`); bot commands
  in anything Claude posts (`@codex`, `@dependabot`) are filtered and do not
  run, so the maintainer triggers them.
- Claude cannot delete branches. Merged branches are deleted automatically;
  closed, unmerged ones are deleted by the maintainer.
- When a Dependabot pull request falls behind `main`, update it with
  `gh api -X PUT repos/ari-ben/clockwork_sim/pulls/<n>/update-branch`.
- Before committing, check that the staged files are exactly the intended
  ones (`git status --short`).
