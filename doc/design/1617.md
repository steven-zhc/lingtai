# Design note for #1617: correct how the docs describe `discuss` and `codex_text`

#1614, #1615 and #1616 are all merged into this worktree (`c4a799347` merges `agent/1616`). The doctor row names below are therefore read from the code as it is now, not inferred from the ticket. Where the ticket text and the code disagree, the code wins, as the ticket says.

## The doctor rows, as the code names them

- **`discuss: <project> signed in`** is the only discuss row left. It is used in two cases:
  - When `discuss.agent` is absent, `firstUsableDiscussRow` builds it (`apps/cli/src/doctor.ts:3635`). Its detail reads `<agent> (first usable) — …` (`:3671`). If no runtime is usable it is a `warn`, never a `fail` (`:3675-3687`): *"none is a `warn`, because a pass needs no discussion"* (`:3621`).
  - When `discuss.agent` is declared, `dispatchedAuthRow(..., 'discuss', ['discuss.agent'])` builds it (`:3876-3879`).
  - On a project that is not sandboxed, the row's detail adds: *"discussions are sandboxed anyway, with the built-in defaults and none of this project's additions"* (`:3871-3873`).
- **`discuss: <project> codex ready` no longer exists.** `codexRoleRowOf` is typed `role: 'triage'` only (`:3471-3477`), and `apps/cli/unit/doctor-titles-projects.test.ts:350` asserts the row is absent. Every doc line that names it must stop naming it. Note that `apps/cli/unit/doctor.test.ts:489` still lists the name in an `areaOf` check. That is a test of grouping, not of the row existing, so do not touch it.
- **`triage: <project> codex ready` stays** (`:3477`), checking the `codex_text` block and its model.

## agents.md:21, where the obvious wording is wrong

The ticket wants this line to say that a sandboxed discussion needs the Claude token when Claude is the runtime taken. **Do not write that `claude: long-lived token` fails in that case. It does not.**

- `claudeTokenRow`'s comment (`apps/cli/src/doctor.ts:3516-3523`) says: *"`discuss.agent` and `triage.agent` are not in it (0126 §6), so a project whose only Claude role is the discussion default does not count."* So the line's last sentence stays true.
- The token matters somewhere else: in the first-usable choice. On a host that can sandbox, `claude-code` counts as usable only when `claude.oauth_token` is set. `discussVerdict` reads the token before probing, and returns *"claude.oauth_token is not set"* without one (`packages/setup/src/discuss-agent.ts:78-84`).
- So without a token and with `discuss.agent` absent, Claude is skipped and the next usable runtime is taken. A declared `discuss.agent` bypasses this (`apps/cli/src/discuss.ts:465-468`). That shows up in `discuss: <project> signed in`, not in the token row.
- The sentence to write: every discussion runs sandboxed; a Claude discussion therefore needs `lingtai token claude`, or, only when `discuss.agent` is absent, Claude is passed over for the next usable runtime (a declared `discuss.agent: claude-code` never falls back and refuses); `discuss: <project> signed in` names which runtime was taken.

The same reasoning applies to Codex and Copilot, from the same function. On a host that cannot sandbox, both are refused for discussion: *"`${id}` is refused on a host that cannot sandbox"* (`:86`). Copilot also needs `copilot.github_token` (`:88-98`). Codex needs nothing beyond its login (`:87`).

Wording for the Codex lines (agents.md:29 and :33), matching ADR 0106 §6 (`doc/decisions/0106-…:107-109`): *"the Codex CLI on its own login, read-only … `codex_text` is not needed for a discussion."*

## Other lines in the same three files that say the same thing

The ticket's Edges say to fix these here, because they are in the three files. None of them is in the Evidence list:

- **`doc/requirements.md:24-25`:** *"`discuss.agent` defaults to `claude-code`, so a Codex-only setup must say so there or it ends up needing `claude`."* Under #1615 this is false.
- **`doc/requirements.md:36-37`:** *"…use Codex for discussion or triage without tools."* Drop "discussion".
- **`doc/requirements.md:86`:** the `api.openai.com` row's Needed-when column reads *"The runtime is `codex` and discussion or triage is model-only"*. It becomes triage only.
- **`doc/requirements.md:118-121`:** prose names `discuss: <project> codex ready` and cites `doctor.ts:2102`. That line number is stale; the row is built at `:3477` now. Name only the triage row and re-cite it.
- **`doc/requirements.md:62`:** the `codex` row's list of roles still includes `discuss.agent`. That stays correct. Optionally add that an absent `discuss:` may also take `codex`.
- Do not change the `claude` row at `:61` to "needed for discussion". Under first-usable, no single runtime is required for discussion.

## config.example.yml

The comment block runs from line 108 (`# --- optional Codex model-only calls`) to line 139.

- **Delete** the `discuss:` sub-example at `:116-119`. Do not convert it to a different runtime. A Codex discussion has no settings tied to `codex_text`, so nothing belongs to this block. Moving a discuss example elsewhere would be a new paragraph, which the ticket does not ask for.
- What remains after the deletion still parses as a recipe when uncommented: the `triage:` example at `:120-123` and the `tools: full` triage example at `:126-129`.
- If you choose to keep a `discuss:` example anyway, it must fit `Discuss`, which is `z.strictObject({ agent, model, prompt, limits: { turns, wall } })` (`packages/recipe/src/recipe.ts`, just after `FIRST_USABLE_DISCUSS`). It must have no `usd` and no `tools`, and its `agent` must be one of `claude-code`, `codex`, `copilot` (`DiscussionAgent`).
- **`:114`** becomes: without this complete block, model-only Codex triage refuses dispatch.
- **`:130`** says *"Discussion may make up to five calls per question."* That is about how much `codex_text` a discussion spends, so it goes. Keep the rest of that sentence (verify prices, billing is separate).
- Do not reword the triage lines beyond this; the ticket puts that out of scope.
- The only test that reads this file is `packages/env/unit/prefix.test.ts:152`. It parses the YAML and reads `github` only, so editing comments cannot break it.

## ADRs and checks

- No ADR is contradicted. 0106 §6 already says all of this (`:100-118`).
- Because this is prose only, `HOME=/nonexistent pnpm test` and `pnpm typecheck` are only regression checks. Nothing in the integration half is relevant.
- The ticket says `pnpm lint` scans `doc/`; the lint script is `"oxlint --type-aware --deny-warnings"` (`package.json:18`). Run it as the ticket asks.
- Also run `pnpm fmt:check`, because the build step runs it on Markdown too.
- Final check: run `grep -n "codex ready" doc/requirements.md doc/agents.md`. It should find only `triage:` rows.
