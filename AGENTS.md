# AGENTS.md

- Tidex is an iOS app plus a web app at `app.tidex.no` in `web/` (read `web/AGENTS.md` before changing it), both on the Convex backend in `backend/`. It has been free since 2026-09-28. Don't add purchase, entitlement or StoreKit code.
- Past earnings get recalculated, not frozen. Read `docs/payroll-history.md` before changing the payroll engines, the tariff catalogue or saved pay entries.
- Endpoints that regular users call must keep working for older iOS builds still in use. Admin functions and screens need no such compatibility, because admins always run the latest build.
- Other agents work in this checkout at the same time. Touch only the files and hunks your task needs, and leave every other change alone, even one that appears mid-task. Never run `git stash`, `git reset`, `git checkout -- <path>` or `git clean` here. Others stage whole files, so check your hunks with `git diff -- <file>` and `git diff --cached -- <file>`. A warning or compile error the user pastes may come from another agent's edit, so check `git diff` for that file first. If unrelated changes block you, work in a fresh worktree off `main`.
- Commit on your own branch in your own worktree off `main`. Commits are always signed. If signing fails, stop and report it. A push to `main` deploys tidex.no. The web app deploys only through `web/scripts/deploy`.
- Build and test only through `scripts/xcode-build-agent.sh` and `scripts/xcode-test-agent.sh`, never raw `xcodebuild`, and read the `tidex-ios-checks` skill first. Build and run every change before it reaches the user.
- The shell is zsh with BSD tools: `sed -i ''`, no `cat -A`, and no `fd`, PIL or ImageMagick. Give `rg` a path, or it waits on stdin. Quote globs, as in `rg -g '*.swift'` and `grep --include='*.ts'`, because zsh fails an unmatched one.
- Before writing docs, comments, release notes or user-facing copy, read `docs/agent-guides/writing-style.md`.
