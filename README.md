# Legacy: the earlier Clockwork prototype

**Reference material only.** This orphan branch holds the earlier prototype of
Clockwork as it was on 2026-10-23: the Python package (`clockwork/`), its tests
and examples, the TypeScript viz (`clockwork-viz/`), the notebooks, and the
prototype's own `docs/` and `workflow/` notes.

- It shares no history with `main` and is never merged.
- The new implementation lives on `main` and is built step by step; code is
  ported from here deliberately, module by module, fixing known issues on the
  way.
- The curated documentation comes from a separate set, added to `main` under
  `docs/_incoming/` (issue #9).
- Read it with `git fetch origin legacy` and `git show origin/legacy:<path>`,
  or check it out in a separate worktree:
  `git worktree add ../clockwork-legacy legacy`.
- This branch is deleted once the port is done.

Nothing here is maintained, linted or tested.
