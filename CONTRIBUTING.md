# Contributing

## Where things live

Work is discussed in conversations, between people or with AI agents; what
comes out of them lands in the repository. Each kind of information has one
home:

| What | Where |
| --- | --- |
| What holds: goals, requirements, architecture, design | `docs/` |
| Decisions on semantics, with the alternatives considered | `docs/adr/` |
| Proof that the documents hold | `tests/` |
| The implementation | `src/` |
| Where the work stands | `HANDOFF.md` |
| What comes next in a slice: scope decisions and steps | `docs/plans/` |
| Work items, their labels and milestones | issues |
| How the work got here | pull requests and git history |

- **Documents and tests are the source of truth.** The code realizes them.
  Where code and documents disagree, that is a defect: a pull request fixes
  whichever is wrong, and neither wins by default.
- **Decisions land in the repository.** A decision reached in a discussion, an
  issue thread or an AI agent session goes into the documents, an ADR or
  `HANDOFF.md` before the issue closes or the work moves on, together with the
  alternatives rejected and why. A conversation is never the record, and a
  closed issue is history, not the current truth.
- **Specifications mark what is free or open.** Each statement in a
  requirement, design document or ADR is one of three kinds. A statement is
  required unless it starts with **Free:** or **Open:**, and an ADR lists its
  free and open points in a section of their own.
  - *required:* every implementation does it, and tests check it;
  - *free:* deliberately left to the implementation; any choice is correct,
    and no test depends on it;
  - *open:* not decided yet; an implementation does not choose, but raises an
    issue or an ADR.
- **Tests come from the specification, not from the implementation.** A test
  of a rule names the requirement or ADR it checks, so that it can be reviewed
  against that text rather than against the code.

## Workflow

- `main` is protected: no direct pushes, no force pushes. Every change arrives
  through a pull request.
- Merging: **squash** by default, so `main` gets one commit per pull request.
  Use **rebase and merge** instead when each commit of the branch tells part of
  the story and is worth keeping.
- Branch names: `<author>/<topic>`, e.g. `claude/skeleton`, `ari/timing-adrs`.
  Head branches are deleted automatically after merge.
- **Updating a branch that is behind `main`:** merge `main` into it, with the
  "Update branch" button or `git merge`; never rebase or force-push a branch
  under review. A rebase rewrites the commits a reviewer has already seen, so
  "changes since your last review" and the one commit per review round no
  longer line up. A squash merge keeps the merge commit off `main`. The one
  exception is a pull request landed with rebase and merge, where a merge
  commit would break the linear history: rebase it once, after the review has
  settled and before the final approval. Any push dismisses an approval, so
  update the branch before approving, not after.
- Work that comes up but does not belong in the current pull request goes into
  a GitHub issue, with a label, in a slice's milestone or the backlog (see
  "Issues and milestones").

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
implements them. `docs/adr/README.md` describes how an ADR is written and
accepted.

## Working in slices

The work is cut into vertical slices, so that something runs end to end at the
end of every slice rather than one layer being polished before the next
starts.

- **A slice is a milestone built around one or more examples** from the
  flagship list in `docs/goals.md`. It takes those examples from requirements
  through ADRs, code and tests to the visualization, and builds only what they
  need.
- **Most of a slice is shared work:** the kernel, the recording format, layout
  policies, the viewer, and their documents and unit tests, which do not
  depend on any example. Only the example's model, its end-to-end test and its
  page in the examples documentation are specific to it.
- **No special cases for examples.** The core, the layout code and the viewer
  never test for a particular example. What an example needs becomes a general
  feature.
- **Strict first.** Where an ADR leaves a rule open, the slice picks the strict
  choice (for example, a second write in one cycle is an error), since relaxing
  a rule later breaks no model. The code enforces every rule with an error
  that names the module, signal and cycle, and a test covers that error; no
  rule exists only in the documents.
- **Documents are curated per slice.** A slice moves the sections of
  requirements, architecture, design and glossary that describe what it builds
  or decides from `docs/_incoming/` into `docs/`, corrected. `docs/` describes
  only what exists or has been decided. What is left in `docs/_incoming/` after
  the last slice gets one review: curate it, file it as an issue, or drop it.
- **`docs/_incoming/` holds only what is not curated yet.** A pull request that
  curates text removes it from `docs/_incoming/` in the same change, so the
  diff shows where each removed part went. Where a passage covers both what
  the pull request curates and something it does not, the pull request
  rewrites the passage down to the part not yet curated; nothing that is
  already in `docs/` stays behind.
- **Curated text drops `<!-- SRC: ... -->` comments.** They point at files of
  the earlier projects that do not exist here; git history records where the
  text came from.
- **A slice is done** when its examples run as tests in CI, produce a
  recording that the viewer shows, its ADRs are accepted, its documents are
  curated, and its shortcuts are filed as issues.
- **Checkpoint.** At the end of each slice, `HANDOFF.md` records a short check
  of the result against `docs/goals.md` and names the next slice, which may
  change the plan for the slices after it.

### Issues and milestones

- Every open issue belongs to the slice that first needs it, or to the backlog
  (no milestone). A slice pulls from the backlog when its examples need
  something.
- Issues set aside on purpose carry the label `deferred` and stay in the
  backlog until they are picked up again.
- Closed milestones keep their closed issues as the record of earlier work.
- A 👍 reaction from the maintainer on an issue's description means it looks
  good to them as written.

### Plans and issues

Anything revised over several rounds of discussion, such as a plan, lives in
the repository and changes through pull requests, so that each change has a
line diff, review comments on its lines and a place in git history. Issues
track single items.

- **A slice's plan is a file,** `docs/plans/<slice>.md`, for example
  `docs/plans/s1.md`. It holds the slice's scope decisions and its steps in
  order, one pull request per step.
- **A slice starts with its plan pull request,** which adds its file under
  `docs/plans/`. Until then, the slice's milestone description and issues
  hold its scope.
- **The pull request that does a step ticks it** in the plan, in the same
  change. A pull request that changes the plan says why in its description.
- **Every step has an issue,** even a thin one: a title, a line pointing to
  the step in the plan, a label and the slice's milestone. The plan names the
  issue next to its step. The details stay in the plan and the documents, not
  in the issue.
- **Sub-issues when the parts are worth tracking.** A step done in two or
  three pull requests needs none: each says "Part of #N" and the last says
  "Closes #N". Give a step sub-issues, one per part, when it is split into
  many pull requests up front, such as a document's outline and sections, or
  when a part might move to another milestone or be dropped. GitHub then
  shows the step's progress as they close.
- **Every pull request links its issue and milestone.** Its description says
  "Closes #N" for the issue it finishes, or "Part of #N" for an issue it
  only advances, and it carries the slice's milestone. A pull request with a
  sub-issue closes the sub-issue and is part of the step's issue. The milestone
  page then lists the slice's pull requests, and each issue lists the pull
  requests that worked on it. An issue that closes without a pull request,
  such as a question answered or an item dropped, gets a closing comment that
  says why or where the answer landed.
- **An issue is one item:** a bug, a task or a question, with a label and a
  milestone or the backlog. Its body says what is wanted and is edited in
  place as that becomes clearer; a discussion that needs more than a few
  rounds moves into a pull request on the documents or the plan.
- An issue is not the final record: what it decides lands in the repository
  (see "Where things live").
- **An issue closes only when its decisions have landed:** each one is in the
  documents, an ADR, a plan or a follow-up issue.

## Reviewing documents

Documents are reviewed with the same care as code. Coding agents build from
them, and no test checks what they say, so review is the only check on their
content. This applies to every document under `docs/`; ADRs also follow
`docs/adr/README.md`.

- **Outline first.** A new document, or a change that adds more than 100
  lines, starts with an outline pull request: its headings, with one line per
  section on what the section will say. The sections follow in their own pull
  requests, each about 150 changed lines of text or less; diagrams do not
  count.
- **Shaped in conversation, settled on GitHub.** A section may be drafted and
  discussed in a conversation, such as a Claude project thread, where it can
  be read rendered, with its diagrams. Once the maintainer agrees with it
  there, it goes into a pull request whose description lists the decisions
  reached and the alternatives rejected, since the conversation is not the
  record.
- **Line comments on the pull request** are the final pass. GitHub's rich
  diff takes no comments; VS Code with the GitHub Pull Requests extension
  shows the rendered preview (Ctrl+K V) beside the source lines being
  commented on.
- **One commit per review round.** The author answers each comment with the
  commit that addresses it, and the reviewer resolves the thread. No force
  pushes.
- **Codex reviews once the content has settled**, just before the maintainer
  approves, so that it checks the final text.
- **Merging accepts.** The maintainer approves the latest commit and merges; a
  merged document is decided. Any later change takes a new pull request, and
  a change to simulation semantics takes an ADR first.

### Review checklist

- **Exact but readable.** Each statement has one reading, and a reader can
  follow it without effort: plain prose, examples, tables and diagrams, never
  the style of a language standard.
- **Required, free or open.** Each statement is one of the three kinds (see
  "Where things live"), and nothing settles a point another document marks
  **Open:**.
- **Consistent.** No contradiction with other documents or the code; status
  markers such as *Planned* are true; each term means one thing throughout
  and is defined where it first appears.
- **Only what exists or is decided.** No links into `docs/_incoming/`, and
  text curated from there is removed from it in the same pull request.
- **Diagrams** are committed as SVG, render on GitHub and in VS Code, and
  match the text.
- **`make lint-md` passes.**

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
earlier docs until they are curated into `docs/`.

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
