# ADR 0006 — AI-driven delivery workflow

**Status:** accepted · 2026-12-17

## Decision
The repo is operated by Claude Code sessions acting as a small team. Conventions live in
`CLAUDE.md` files (root + per app). Reusable roles live in `.claude/agents/`
(code-reviewer, test-engineer, contract-guardian, design-reviewer) and workflows in
`.claude/skills/` (`deliver`, `contract-change`). Every work package ends with the `deliver`
skill: independent code review by a fresh agent → fix → tests for happy and alternative flows →
commit & push. Subagents never run on the `fable` model (opus for review/design judgement,
sonnet for mechanical work).

## Consequences
+ Parallel work packages with disjoint file ownership (see ROADMAP).
+ Review is independent of the author's context.
