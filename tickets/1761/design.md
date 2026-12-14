# Design note: #1761, the seed documents follow 0132 §12–§13

## 1. Read the ADR from `main`. This branch does not have it

The worktree is `steven-zhc/studio` at `425e5700d`. Its ADR 0132 is still the old version: in it, §12 reads *"A seed is a directory that describes itself"* and covers only `name`, `description` and `params`. The decided text is on `main` and is not an ancestor of HEAD:

- `11a752c5b` (*Merge pull request #1756*)
- `54a9952b4` (*0132: a seed with params whose taken-if names none of them always runs, and is checked only after*), committed straight to `main` after the merge.

Work from:

    git show main:doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md   # §12 at :233, §13 at :315

Do not merge `main` in, and do not copy the ADR across. The ADR is out of scope, and the PR into `main` brings it in. Merging is safe because no file this ticket edits has changed on `main` since the merge base `aae378723`: `git diff --stat aae378723 main -- doc/plugins doc/design/zh doc/milestone doc/README.md` is empty.

`54a9952b4` is part of what the documents must say. The code already does it at `packages/verify/src/seed-loop.ts:470`, which pre-checks only when `Object.keys(seed.params).length === 0 || PARAM_NAMED.test(seed.taken.command)`. The comment at `:472` reads *"Already made with these params? Then it is skipped: a seed is not idempotent, and running it again would fail."*

## 2. Which files

The ticket's list is incomplete in one direction and has nothing to change in another.

- **Add `doc/reference.md`.** It is in the ticket's own `git grep -l SEED.md` output but was dropped from the list. Its old-shape text:
  - `#### a seed` (:442–486) has no `needs`, no chain and no `{param:}`.
  - The placeholder list at :360 names `{run:dir}` and `{port:}` only.
  - `given: <seed> <sentence>` at :433 does not say that the line runs a chain.

  The Edge *"no page is left describing the old shape"* holds this ticket to it.
- **Add `e2e/example.md` §Seeds (:20–24).** Its last sentence, *"Seeds are not idempotent: give each use case its own project"*, is the old run-alone shape. Under §12 a second `given:` naming project `demo` skips it. Replace that sentence with: name the seed for the lowest kind of data the case needs; that seed's needs run first, and each is skipped when its data already exists with those params.

  This file is not only documentation. It is the recipe's default `verify.example` (`packages/recipe/src/verify-block.ts:20`, `DEFAULT_EXAMPLE = 'e2e/example.md'`), so the edit reaches every later ticket's cases agent. That is intended. It also matters for the next point.
- **The cases agent's prompt does not show `needs`.** `seedsSection` (`packages/actions/src/acceptance-action.ts:162-185`) lists each seed's name, description and params, then writes `` `given: <seed> <sentence>` ``. It shows no `needs` and has no "lowest seed" rule. So `doc/plugins/acceptance.md` must describe what the code does: the agent picks a seed from name, description and params. It must not claim the agent is told to name the lowest seed. Adding `needs` to that prompt is a code change, not this ticket's work; record it as a finding.
- **`doc/milestone/0.17.0/0.17-zh.md` needs no edit.** Its only seed mention is :187, *"格式学 SEED.md 和 SKILL.md"* ("the format follows SEED.md and SKILL.md"), which compares file formats. No line describes how seeds behave. Say so in the PR body so the Done-when box is visibly checked rather than silently skipped.
- **Leave these alone:** `tickets/*/design.md` and `tickets/*/TICKET.md` (history), `apps/cli/assets/skills/write-seed/SKILL.md` (#1760 did it, `046f77767`), and `doc/cli.*`.

## 3. What each page says, and where it gets the text

Each page restates §12–§13 in its own language and register. Cite the code at HEAD, because the line numbers the pages cite today have moved under #1757–#1759. For example, `acceptance-guide.md:208` cites `seeds.ts:51-89` for the frontmatter, but the `needs` reader is now at `packages/verify/src/seeds.ts:92-98`. Re-cite every `file:line` you keep.

| Topic | Source to cite |
|---|---|
| `needs` refusals | `seeds.ts:96` (*"needs is not a list of seed names: write needs: [project]"*); a cycle at `:218` (*"its needs form a cycle: …"*); an unknown or refused seed at `:233-235` |
| The chain | `chainOf` in `seed-loop.ts:134`; the one params call is the schema at `:163-176` and the prompt at `:210` |
| `{param:}` | `packages/verify/src/placeholders.ts:6`, `:58` |
| A missing parent is said, never made | `e2e/seeds/lib/seeds.ts:52` (*"project … is not registered; run the project seed first"*) and `:69` |

**Command output.** Quote it exactly as the code prints it; do not paraphrase.

- `seed run`'s lines (`apps/cli/src/verify-seed.ts:605-613`):
  - `chain: project → ticket → attempt`
  - `params <seed>: k="v", …`
  - `<seed>: took`
  - `<seed>: skipped (taken)`
- `seed list` (`verify-seed.ts:181-190`):
  - `  <name> — <description>`, then `      needs: …`, then the params, each on its own line
  - `  refused <dir>: <reason>` for each refused directory
- `seed show` (`verify-seed.ts:351-361`): the name, then `  dir:`, the description, `  needs: none|…`, `  params: none|…`, `  taken-if: …`, a blank line, and the body.

**Examples.** Use the four seeds in `e2e/seeds/` with the params in their `SEED.md` frontmatter:

- `project`: `project`
- `ticket`: `project`, `number`, `title`, `kind`
- `attempt`: `project`, `ticket`, `until`, `red`, `evidence`, `worktree`
- `pr-history`: `project`, `merged`, `closed`

**`given: pr-history` in `acceptance-guide.md` (:296).** Keep the quotation; it is `tickets/1547/cases.md` verbatim and still valid. Add what it now runs: the chain `project → pr-history`, with `project` skipped when it is already made.

**Example B in `acceptance-guide.md` (:311).** Update the list of seeds there to the four. Keep the conclusion that no seed makes the state. Change the remedy to §13: `seed write` first extends the seed that makes that kind of data.

**`e2e-acceptance.md`.** This is a discussion draft that records changes as dated notes; §七 and §八 are already marked superseded at :9. Follow that style:
- Add a dated line under :9.
- Rewrite §十二's *"seed 是一个目录"* ("a seed is a directory", :375–460) and *"让 agent 帮着写 seed"* ("have an agent help write seeds", :539–) in place.
- Do not rewrite §七 or §八.

**`doc/README.md:118`.** In the 0132 row, add three things: one kind of data per seed, with its state in params; a `given:` line runs its seed's `needs` chain; and `seed show`.

## 4. `acceptance-zh.md`: the operator is running it

**1A intro (:129).** Change it to say that four seeds exist, `project`, `ticket`, `attempt` and `pr-history`, each making one kind of data.

**1.2 (:133–157).** It asks `seed write` for the attempt seed that #1759 has since written by hand. Re-pointing the step at that seed is wrong, because `attempt` now exists. Make 1.2 test the other half of §13: *"The agent first looks for the seed that makes that kind of data and adds a param to it."*

- **Sentence:** a new state of an existing kind, for example a paused project (`ProjectPaused`, `packages/domain/src/events.ts:2706`; `lingtai pause` is the application's CLI, which the skill prefers).
- **What the operator should see:**
  - The diff touches only `e2e/seeds/project/`, adds a param, and adds no directory.
  - The branch is `seed/project`, because the name is read off the diff (`apps/cli/src/seed-branch.ts:495`, `:534` `seed: ${name} on ${branchOf(name)}`).
  - `seed show project` reads the caller's checkout (`apps/cli/src/verify.ts:178`), not the `seed/project` worktree, so before a merge it still shows the original params; the new param appears only after `seed merge` and the checkout has it.
- **Merge or drop:** default to `drop`, since nothing later needs it. That also exercises `drop`, so delete the *"再 `seed write` 一个随便的"* ("`seed write` another throwaway one") paragraph.

**#1740 paragraph (:155).** Point it at the existing `attempt` seed with `--until`, `--red`, `--evidence` and `--worktree`. Do not assert that #1740 is still held at `design`. That is settled by the last `StepEnded` on its stream (`lingtai status lingtai --issue 1740`), so write it as a condition.

**1.3 (:159–178).**
- Keep *"a team project that already has a merged PR"* → `pr-history`. The expected output gains `chain: project → pr-history`, a `params` line per seed, and `project: took` then `pr-history: took`.
- Add one run whose chain is three deep: a ticket waiting at `proposed` after `review` gives `chain: project → ticket → attempt`.
- Add `seed list` and `seed show attempt` as a step.
- Say that `skipped (taken)` does not appear under `seed run`: it starts a fresh environment, so the first seed of a chain is never already made. It appears for a case's second `given:` line.
- Leave the optional `verify run` line (:178) as it is. `apps/cli/src/commands.ts:810` still says *"A `given:` line is broken here"*.

**Records table (:288–).** Leave the rows alone. They are what happened.

## 5. Edges and checks

**Edges.** None of the listed edges apply. This change edits documents only, with no process, retry or concurrency.

**Cost to later changes.** Every `file:line` you add is one that a later seed change moves. Cite only what a sentence needs.

**Checks.**
- `pnpm lint` is oxlint and `pnpm fmt:check` covers only `*.ts` and `doc/events.json` (`package.json:16-18`), so neither reads a markdown file.
- The check that does is `apps/site/unit/docs.test.ts`, in `pnpm test`. It verifies that *"the links inside those files reach"* (:41). Run `pnpm test` after the edits.
- Before committing, run `git grep -n "attempts-past-admit\|given: <seed> <sentence>\|its own project" -- doc e2e/example.md`. It should return nothing except deliberate quotations.
