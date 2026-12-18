## Design note: #1847, three documents brought up to what #1834, #1837 and #1839 do

### All three code tickets have landed, so the wait is over

All three are merged into this worktree's HEAD: `ac3ecb369` (agent/1834), `2ddaf577a` (agent/1837) and `7a5a0714c` (agent/1839). This is a team project, so landing on `steven-zhc/studio` is what counts as landed (CLAUDE.md, #1423). The *closed without landing* edge does not apply, and no row is dropped. Write each sentence from the code cited below, not from the tickets' wording.

### How to cite the deciding ticket in an ADR

ADRs state no history, but "Done when" asks each place to cite the ticket that decided it. Do both by putting the ticket number in parentheses on the sentence that states the rule, the way 0108 §13 already does with *"(#1210)"* and *"(#1279)"*. Do not write "no longer", "now" or "since". Edit the ADRs in place: this repo keeps one ADR per topic and edits it when a decision changes (doc/README), and the code has already made each decision. No superseding file is needed.

### ADR 0132: §2's table changes too, not only §7

§7 says the check translates *"each sentence into one of §2's forms"*. §2's table is where those forms are listed, and its operator list (*"`=`, `contains`, `does not contain`, `matches` or `count =`"*) has no `!=`. If you fix §7 alone, it still points at a list that is wrong. Edit both. This is inside ADR 0132, so it stays within "the three places".

- **§2.** Add `!=` to the value check's operators: `CheckOp` is `'=' | '!=' | 'contains' | 'does not contain' | 'matches' | 'count ='` (`packages/verify/src/cases.ts:10`). The style row needs it as well: *"a style check takes "=" or "!=" only"* (`cases.ts:83-84`).
- **§7.** One sentence may translate into several steps, run in order (#1834). In `cases.steps.json`, such an entry holds `steps` instead of `step`, and a one-step entry keeps `step`, *"so a file written before this stays byte for byte"* (`packages/verify/src/translation.ts:24-31`). A part that does not parse refuses the whole line and names the part (`translation.ts:358-359`).
- **§7's last sentence.** It says the PR body shows each sentence beside its translation. That stays true: a split sentence appears once for each of its steps (`packages/conductor/src/pr.ts`, `current.flatMap((e) => stepsOf(e).map(...))`). No change is needed.

### ADR 0108 §13: rewrite one bullet

Rewrite only the first bullet's last sentence, from *"a ticket released for a red base is an ordinary queued ticket, and a person's requeue or `now` on it works as on any other"*. Keep *"No ticket carries a hold of its own"*. Replace the rest with what the code does:

- **It comes back in two ways, and both happen by themselves** (#1837): *"taken again by itself once `<base>` moves or the recipe's build command changes"* (`packages/domain/src/wait-words.ts:173-174`).
  - **The base moves.** That is the sha comparison the paragraph already states.
  - **The build command changes.** The paragraph has no word for this case, so add the reason: a red recorded for a command the recipe no longer runs counts as not red. The code is `if (action === undefined) return { notRed: 'not-built' }` (`packages/domain/src/integration.ts:191-192`).
- **A person's commands do not bring it back.**
  - `requeue` and `start-new-attempt` refuse it as `not-blocked`, because the ticket is queued, not blocked (`packages/conductor/src/approve.ts:404-411`, `apps/cli/src/start-new-attempt.ts:91-97`).
  - `now` passes it over the same way the queue does. `passOverForRedBase` is *"Shared by every path that picks a ticket to claim — the queue's and a `now` request's"* (`packages/conductor/src/base-red.ts`, the comment above `passOverForRedBase`).
- **Every sentence about the red base names the fix(base) ticket**, or says Lingtai opens one (`baseFixText`, `wait-words.ts:177-179`). Two examples are the pass-over line (`base-red.ts:117-122`) and the route's `why` (`baseRedText`, `wait-words.ts:190-195`).

The second and third bullets already match the code. Leave them as they are.

### The acceptance guide: rewrite the whole block, not just line 179

Lines 181-188 follow from line 179's false premise:

- line 181 says `--env` runs only case files *"**不带 `given:`**"* (with no `given:`);
- line 188 sends the reader to `seed run` to see the state `tickets/1547/cases.md` needs.

Rewrite 179-188 as one block. After #1839:

- **Under `--env`, `given:` runs its seed** in the environment Lingtai started. `seeds.log` is written beside `environment.log`, and the seed model's calls are in the spend line (`apps/cli/src/verify.ts:317`, `doc/cli.md`'s `--env` entry). So `verify run tickets/1547/cases.md --env web` is the example to give.
- **Under `--base`, a `given:` fails** with the message to use `--env` or `seed run` (`baseSeed`, `verify.ts:225-237`, wired at `:657`).
  - It is no longer *broken / no seed declared*: the code comment says *"A seed that fails, not an absent one"*.
  - Before you write what the reader sees for that case, check the result name in `packages/verify/src/run.ts` where a `SeedFailed` from `deps.seed` is mapped. Do not assume it.
- **`seed run` stays** in the guide, now as the way to leave the app in a state and look at it by hand. It is no longer the workaround for case files with `given:`.

Follow the guide's own convention: every claim carries a `file:line`. Line 179 currently cites `verify.ts:434-460` and `run.ts:339`, and both are stale.

**Leave lines 190-196 alone.** They say not to run `--env web` in the repository where the board runs, and to open a worktree instead. That has been out of date since #1829, because `--env` uses a worktree of its own. But #1829 is not one of this ticket's three tickets. Name it in the PR as a backlog item.

`doc/cli.md` already says what #1839 does, and it is not one of the three places. Do not touch it. `doc/design/` has no English twin of the guide (`acceptance.md` is a different document), so only the Chinese file changes.

### Checks

This is a docs-only change. `pnpm fmt:check` and `pnpm lint` are the checks that see it. Run `fmt:check` too, because oxfmt may reflow Markdown. Nothing needs `pnpm test:integration`.
