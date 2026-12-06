# Contributing

## Workflow

- `main` is protected: no direct pushes, no force pushes. Every change arrives
  through a pull request.
- Merging: **squash** by default, so `main` gets one commit per pull request.
  Use **rebase and merge** instead when each commit of the branch tells part of
  the story and is worth keeping.
- Branch names: `<author>/<topic>`, e.g. `claude/skeleton`, `ari/timing-adrs`.
  Head branches are deleted automatically after merge.
- Work that comes up but does not belong in the current pull request goes into
  a GitHub issue, with a label and a milestone.

## Pull request rules

These apply to every author, human or AI agent.

- **Title:** imperative, at most 72 characters. With a squash merge it becomes
  the commit subject on `main`.
- **Description:** follows the template in
  `.github/pull_request_template.md`: what, why, how it was verified, which
  docs changed, follow-ups.
- **Scope:** one concern per pull request, roughly under 400 changed lines, not
  counting `uv.lock` or other generated files. Split anything larger.
- **No unrelated refactoring.** A cleanup you notice along the way gets its own
  pull request or an issue.
- **Assumptions are stated** in the description, so the reviewer can check
  them.
- **Attribution:** commits co-written by an AI agent carry a `Co-Authored-By:`
  trailer naming it.

## What a pull request contains

A step changes documents and code together. A pull request:

1. updates every document its change affects: requirements, ADRs, design,
   roadmap. A status marker such as *Planned* or *Not implemented* is true only
   if the code in the same pull request makes it true;
2. adds or changes code with tests for every new path, including the guards;
3. passes `make check` locally and in CI.

Decisions that set semantics (timing, write and retention rules, advancement,
clocks) go into an ADR first, in their own pull request, before the code that
implements them.

## Checks

| Command | What it runs |
| --- | --- |
| `make format` | Ruff format and auto-fixable lint fixes |
| `make lint` | Ruff lint |
| `make lint-md` | markdownlint on every Markdown file |
| `make typecheck` | Pyright, strict |
| `make test` / `make cov` | Pytest, without / with branch coverage |
| `make check` | All of the above, as CI runs it |

`make lint-md` runs [rumdl](https://github.com/rvben/rumdl), a Markdown linter
installed by `make sync` like the other dev tools. Its rules are in
`.markdownlint.yaml`, which the VS Code "markdownlint" extension also reads; if
the two ever disagree, CI is the source of truth. Fix warnings rather than
suppressing them; configure a rule only where the fix is impossible, and say why
in the config. `.markdownlintignore` skips `docs/_incoming/`, which holds the
earlier docs verbatim until they are curated into `docs/`.

## Dependencies

- The simulation core imports the standard library only. Third-party packages
  are allowed only in the optional layers, the subpackages
  `clockwork_sim.analysis` and `clockwork_sim.export`, and the core never
  imports those layers.
- `tests/test_dependencies.py` enforces both rules. It discovers core modules
  by itself and allows exactly the standard library, so it needs no editing
  when modules or dependencies are added.
- Each optional layer's packages go into the extra of the same name in
  `pyproject.toml`; packages for the example scripts go into `examples`.
- `uv add --optional <extra> <pkg>` or `uv add --dev <pkg>`; commit the updated
  `uv.lock`.
- Dependabot (`.github/dependabot.yml`) opens one grouped pull request a week
  for the Python packages in `uv.lock` and one for the actions CI uses, labelled
  `dependencies`. Review and merge them like any other pull request.

## Commit messages

Imperative subject of at most 72 characters, a blank line, then the why. With
squash merging, the pull request title and description become the commit, so
write those with the same care.
