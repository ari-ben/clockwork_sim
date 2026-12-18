# Notes for AI agents

Rules for any AI agent working in this repository: coding agents and PR
reviewers alike. CONTRIBUTING.md is the source of truth for workflow; read it
first. In short:

- Work on an `<agent>/<topic>` branch (e.g. `claude/skeleton`) and open a pull
  request against `main`; never push to `main`. The maintainer merges.
- Follow the pull request rules in CONTRIBUTING.md: title, description
  template, one concern per pull request, no unrelated refactoring, stated
  assumptions, a `Co-Authored-By:` trailer on every commit.
- Work is cut into vertical slices ("Working in slices" in CONTRIBUTING.md):
  shared code with no special cases for examples, strict rules first, and
  documents curated from `docs/_incoming/` by the slice that needs them.
- Documents and code change together; an ADR precedes any change to simulation
  semantics.
- Documents are reviewed like code: outline first for more than 100 lines,
  then small pull requests checked against the review checklist. See
  "Reviewing documents" in CONTRIBUTING.md.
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
  module by module, and fix its known issues as you go. They are recorded in
  `docs/prototype-review.md`, each mapped to a milestone or issue.
- Work that comes up outside the current pull request goes into a GitHub issue,
  not into the pull request.
- `docs/_incoming/` holds the part of the earlier docs that is not curated
  yet. It is not authoritative: read it as reference only and never link to
  it. A docs pull request moves text from there into `docs/`, with
  corrections, and removes it from `_incoming/` in the same change; a passage
  only partly curated is rewritten down to the rest. No other edits.
- The earlier prototype's code is on the orphan `legacy` branch
  (`git fetch origin legacy`). It is reference only and is never merged.
- `HANDOFF.md` says where the work stands. Read it at the start of a session.
  Update it in the pull request that changes the state of the work (a step
  finished, a decision made, a direction changed), not as a separate chore.
  Keep it short: current state, next step, open decisions, gaps. History
  belongs in git and issues.
- "Where things live" in CONTRIBUTING.md says where each kind of information
  belongs. Documents and tests are the source of truth; a decision reached in
  a discussion lands in the repository. Never settle a point a document marks
  **Open:**; raise it as an issue or an ADR.

## Review guidelines

For AI reviewers of pull requests (Codex reads this section). The maintainer
reviews design and intent; your job is to catch what slips past that.

Report only real defects, at P0 or P1 severity:

- **Correctness:** code that does not do what the pull request says, breaks
  existing behaviour, or fails on an input the code accepts.
- **Simulation semantics:** anything that changes timing, signal values, write
  or retention rules, or execution order without an accepted ADR, or code
  that settles a point a document marks **Open:**.
- **Missing tests** for a new code path, including error and guard paths.
- **Docs that contradict the code** in the same pull request, including status
  markers such as *Planned* or *Not implemented*.
- **Document defects** against the review checklist in CONTRIBUTING.md: a
  statement with more than one reading, a passage a reader would likely
  misread, a contradiction with another document, or a diagram that disagrees
  with the text.
- **Repository rules:** a third-party import in the core or the core importing
  an optional layer, an ADR missing before a semantics change, an edit to
  `docs/_incoming/` other than removing text curated in the same pull
  request, or unrelated changes mixed into the pull request.

How to report:

- One comment per issue, on the line it concerns: what is wrong, why it
  matters, and a concrete fix if it is clear.
- Do not restate the diff, praise, or summarize the pull request.
- Do not comment on formatting, naming taste or style that Ruff, Pyright or
  the Markdown lint already enforce.
- Do not suggest optional refactors or speculative improvements.
- If nothing meets the bar, say so in one line. An empty review is a good
  review.
