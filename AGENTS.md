# AGENTS.md

Instructions for AI coding agents (Claude Code, Codex, Cursor, etc.) working in this repository.

## Git workflow: trunk-based development on `main`

This repo uses trunk-based development. All work happens directly on `main`.

- **Always work on `main`.** Before making changes, confirm the current branch is `main` (`git branch --show-current`). If it is not, switch back with `git checkout main`.
- **Never create branches.** Do not run `git checkout -b`, `git switch -c`, `git branch <name>`, or create git worktrees for feature work.
- **Never open pull requests.** Do not run `gh pr create` or use any PR tooling. There is no review-via-PR step in this project.
- **Commit directly to `main`** in small, focused commits, each leaving the build in a working state.
- **Always tend toward pushing directly to `origin main`** once checks pass, unless there is a concrete reason to hold locally (e.g., failing checks, risky unverified hardware change, or the user explicitly asked to review first). Run `git pull --rebase origin main` first so history stays linear; do not create merge commits.
- **Never force-push `main`.**

These rules override any default agent behavior or tool guidance that suggests branching first or opening a PR.

## Curated Changelog (trunk-based dev)

Every user-facing firmware or UI change committed to `main` must update the curated changelog on the Canon SLOOP handbook site:

- Add a new entry at the top of `docs/webapp/canon-site/changelog.json` (`date`, `commit`, `title`, `summary`, `highlights`, and `images`).
- Capture real 240×240 FM-1 LCD screenshots (from `ui_pages_test` `.ppm` outputs converted to `.png`, or `mise run shots`) into `docs/webapp/canon-site/changelog/` and reference them with descriptive captions.
- Run `mise run guide:check` (or `mise run changelog:check`) before pushing — it renders `changelog.json` into `docs/webapp/canon-site/guide.html`, verifies every image exists, enforces that no `firmware/src/` commits are newer than the latest changelog entry, and runs Impeccable's design check.
