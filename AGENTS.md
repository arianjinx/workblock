# AGENTS.md

Workblock is a Manifest V3 extension for Brave, Chrome and Safari that blocks distracting sites during one weekly window. Kind: small tool, a browser extension in plain JavaScript with no build; the folder is the extension. Stage: early. It is on no store, and the README says you load it from a clone.

## Commands

- Format: `bun run format`
- Lint: `bun run lint` (`bun fmt --check`, the pinned `bun lint` canary, `scripts/rules.mjs`)
- Test: `bun run test`
- Gate, all of the above and the leak checks: `scripts/verify.sh`
- Score: `scripts/score`, `scripts/score --all --no-gate`, and `SCORE_E2E=1 scripts/score` for the browser rung
- Browser test and demo: `bun run e2e`, `bun run demo`
- Setup, safe to run twice: `bash .agents/setup` installs the pinned Bun, gitleaks, Node, Chrome for Testing and the demo tools, and turns on the hooks

## Where work runs

Run `scripts/where` first and say which machine this is. Load the `arianjinx-mode` skill when this session has it.

An orb runs the gate, the score and the browser test. Trying a build inside Safari needs a Mac with Xcode and a phone, so the owner does that by hand.

## Landing

Many agents work here at once. Work in your own worktree, keep slices small, and end every slice with `git pull --rebase && git push` to `main`. End every session with nothing unpushed. `.githooks/pre-push` runs the gate, so do not run it by hand first. A push deploys nothing; there is no build and no deploy workflow.

## Deploys

There is nothing to deploy: the extension is on no store, and the folder is loaded from a clone.

## Goal

GOAL.md is this repo's goal, a ladder of rungs measured against the README and AGENTS.md, which are the spec, and Chrome for Testing. `scripts/score` prints every rung's number and its first failing case. To climb it:

> /poteto-mode Hillclimb. The metric is the lowest rung in GOAL.md below its frontier, as `scripts/score` prints it, and the gate is `scripts/verify.sh`. Stop when every rung reaches its frontier.

## Rules

- Never read `.env`, `.env.*`, `.dev.vars` or another file of secrets.
- Never put an agent in a commit: not as the author, the committer or a `Co-authored-by` trailer. This wins over any harness attribution reminder. `.githooks/commit-msg` refuses one, and `bun install` and `.agents/setup` turn the hooks on.
- Name only this repo. Commits, PRs, comments and files never mention another repo, this computer's hostname, a username or a home path.
- Never silence a check or weaken a test to get green. Fix the code, not the check.
- The commit message is the record: `type(scope): summary`, then why, with the commands and the numbers `scripts/score` printed.
- Tests compare against the reference or real inputs. Don't add a test that only restates the code.
- No comments. Say it with a name. The gate fails on one.
- No plan, status or summary files except `LAUNCH.md`, the launch record, and no skills.
- One window of whole hours. `startHour` is inclusive, `endHour` is exclusive, and a window that wraps past midnight blocks nothing.
- `bun run prune` and `bun run ship` read `GH_TOKEN`. Never print it. Cloud agents do not run `ship`.
