---
name: deliver
description: Definition-of-Done pipeline for a finished work package in the Stint repo — independent code review by a fresh agent, fixes, tests for happy and alternative flows, then commit and push. Use when a feature/work package is implemented and before anything is committed or pushed.
---

# Deliver

Run these steps in order. Do not skip; do not commit before step 3.

## 1. Independent review
- Make sure everything is saved and `dart analyze` / `npm run lint` (where relevant) are clean.
- Spawn the `code-reviewer` agent (model **opus**, never fable) with: the work package name, the paths
  it owns, and the base (`origin/main`). Do not pass your own opinion of the code.
- If the change touches the contract, API routes or the web client, also spawn `contract-guardian`
  in the same message (parallel).
- For UI work with the app running, also spawn `design-reviewer`.
- Fix every blocker and major finding. For minors, fix or note why not. If a finding is wrong,
  say why in one line.

## 2. Tests
- Spawn `test-engineer` (or write tests yourself if small) to cover **all happy paths** and the key
  **alternative flows**: validation 400, unauthenticated 401, foreign resource 404, conflicts 409,
  realtime side effects, UI empty/error states.
- Run the full relevant suites: `dart test` (api + core), `cd apps/web && npm test -- --watch=false`,
  `npm run lint:contract`. Everything green. Never weaken tests to pass.

## 3. Commit & push
- `git status` — make sure no secrets, databases (`*.db`), build output or `node_modules` are staged.
- Conventional, small commits (`feat(api): …`, `test(api): …`). **No AI attribution trailers.**
- `git fetch origin && git rebase origin/main`, re-run tests if the rebase brought changes.
- `git push -u origin HEAD` (feature branch), then fast-forward main: `git push origin HEAD:main`.
  If main moved and the push is rejected, rebase again and retry. Never force-push main.
- Report: commits, test counts, review findings fixed/declined.
