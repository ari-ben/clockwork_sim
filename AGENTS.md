# Notes for AI agents

Rules for any AI agent working in this repository: coding agents and PR
reviewers alike. CONTRIBUTING.md is the source of truth for workflow; read it
first. In short:

- Work on an `<agent>/<topic>` branch (e.g. `claude/skeleton`) and open a pull
  request against `main`; never push to `main`. The maintainer merges.
- Follow the pull request rules in CONTRIBUTING.md: title, description
  template, one concern per pull request, no unrelated refactoring, stated
  assumptions, a `Co-Authored-By:` trailer on every commit.
- Documents and code change together; an ADR precedes any change to simulation
  semantics.
- Run `make check` before pushing. It must pass on Python 3.12 and 3.13.
- The core is stdlib-only. Third-party packages are allowed only in the
  subpackages `clockwork_sim.analysis` and `clockwork_sim.export`, and the core
  never imports them. `tests/test_dependencies.py` enforces this.
- Markdown must pass `make lint-md`. Fix warnings rather than suppressing them.
- Prefer readability over cleverness: this is an educational reference model
  that a later Rust/C++/C# port will be checked against. Avoid Python-only
  tricks (dynamic `__getattr__` APIs, identity-based behaviour) that a port
  could not reproduce.
- The earlier prototype is reference material only. Port from it deliberately,
  module by module, and fix its known issues as you go (they will be recorded
  in the roadmap once the docs are imported).
- Work that comes up outside the current pull request goes into a GitHub issue,
  not into the pull request.
- `docs/_incoming/` holds the earlier docs verbatim. It is not authoritative:
  read it as reference only, never edit it in place, and never link to it. A
  docs pull request moves one section from there into `docs/`, with
  corrections, and deletes it from `_incoming/` in the same change.
- The earlier prototype's code is on the orphan `legacy` branch
  (`git fetch origin legacy`). It is reference only and is never merged.
