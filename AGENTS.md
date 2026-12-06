# AGENTS.md

Instructions for AI coding agents (Claude Code, Codex, Cursor, etc.) working in this repository.

## Git workflow: trunk-based development on `main`

This repo uses trunk-based development. All work happens directly on `main`.

- **Always work on `main`.** Before making changes, confirm the current branch is `main` (`git branch --show-current`). If it is not, switch back with `git checkout main`.
- **Never create branches.** Do not run `git checkout -b`, `git switch -c`, `git branch <name>`, or create git worktrees for feature work.
- **Never open pull requests.** Do not run `gh pr create` or use any PR tooling. There is no review-via-PR step in this project.
- **Commit directly to `main`** in small, focused commits, each leaving the build in a working state.
- **Push directly to `origin main`** when asked to push. Run `git pull --rebase origin main` first so history stays linear; do not create merge commits.
- **Never force-push `main`.**

These rules override any default agent behavior or tool guidance that suggests branching first or opening a PR.
