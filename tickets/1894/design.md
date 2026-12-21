I've checked the page against the code and ADRs, and the ticket is clear enough to build without questions. Here is the design note:

---

The whole change is in `doc/when-it-fails.md`. It touches no code, no seeds and no ADR. It follows 0108 §25 (`doc/decisions/0108-a-refusal-buys-a-round.md:685-745`) and doesn't change it.

## How words are counted

"The site's count" is `proseOf` in `apps/site/unit/docs.test.ts:124-130`. It removes ` ``` ` fences and `<!-- … -->` comments, then splits on whitespace. That gives **899** for this page today, and **60 of those tokens are table pipes**. Every new table row costs about 5 pipe tokens before any words go in. The target is ≤ 899 with this command:

    node -e 'const t=require("fs").readFileSync("doc/when-it-fails.md","utf8").replace(/```[\s\S]*?```/g,"").replace(/<!--[\s\S]*?-->/g,"").trim().split(/\s+/);console.log(t.length)'

Nothing in the suite checks this page's length, so run the command before you commit.

## The table (`:20-32`)

**Narrow `:24` rather than leave it beside the new row.** Change *"or the checks stay red"* to say the `run:` checks: unit tests, lint, typecheck. Keep *"Rule for red checks"*. Reason: 0108 §25 says *"A `run:` check that went red … is `red`, and the built-in `same-worktree` sends it to `fixRefusal`"*, while a ticket's cases going red is `acceptance-red`. If `:24` keeps the unqualified "checks", the page still claims every red is answered by a rule. That is the Problem the ticket names.

**Put the new row straight after `:24`: a red acceptance.**
- **What happens:** a judge gives each failed line one cause, using the cause names exactly as they appear in 0108 §25, in backticks:
  - `code`: the implementer fixes it.
  - `cases`: the cases agent changes or retranslates the line.
  - `flaky`: the cases run once more.
  - `tooling`: no agent acts. The line is filed as a held bug, counts as blocked, and the ticket still lands, with the PR listing each blocked line beside its ticket.
- **Who:** the AI judge if the recipe declares `judge:` with `when: acceptance-red`. Otherwise it is a rule: both agents run again (`packages/domain/src/failure/respond.ts:975-976`; 0132 §7).
- **The limit:** the same fix rounds as `:24`. 0108 §25 says *"Every round spends `refusalFixes`; there is no new bound"*, so write "the same 6 fixes (**recipe**)". Add that `flaky` is offered once per attempt (*"`flaky` is offered once per attempt, and its run is one run whichever way it was bought"*). Write that out in this row; don't point to `:23`, which covers `run:` checks.

**How to word `tooling`.** This is where the ticket's Watch-out bites, so say where the bug is filed in the same clause: "in your project when the fault is your seed". 0108 §25 says *"A seed is the project's, and its ticket is opened in the project"*, and `tooling-filing.ts:17` says *"A seed is always the project's"*. When the fault is Lingtai's own runner or translation, the task page and the PR say so. Do not write "Lingtai files a ticket" without that qualifier. The cell will be long; keep it, and save words elsewhere on the page.

**Add a second row: the acceptance environment will not start.** That is `setup` failing, `start` exiting, `ready` not answering, or the cases not parsing (0132 §6). Who: You. Limit: no fix round, no tries. Also put here a seed whose log shows the environment itself down. 0108 §25 says that case *"is not a line's at all but `environment` (§18)"*, so it is not a `tooling` line, and leaving it out would let a reader think it is. Place this row just above `:32` *The setup is broken*, its nearest neighbour.

**Do not promise anything about re-running a blocked line.** 0108 §25 says *"Running a blocked line again once its ticket is fixed is not decided."*

## The paragraph (`:34`)

Add one sentence: setup does not write the acceptance judge, so you add `judge: … when: acceptance-red` at `proposed:` yourself, with a link to [Acceptance](acceptance.md) (chapter 9, `apps/site/src/lib/docs.ts:175`). Setup writes only the `findings-judge` entry (`packages/setup/src/project-list.ts:1874`), and `git grep acceptance-red -- packages/setup/src` finds nothing.

Chapter 9 doesn't carry the four causes yet (`doc/acceptance.md:49,60`); #1905 adds them in this batch. Use 0108's cause names exactly, so both pages agree whichever lands first.

## Where to trim (about 100 words)

The new rows plus their pipes come to roughly 100 tokens. The biggest saving is the triage clause in `:34`: *"claude-code for a claude-code project, codex with its tools on … claude-code if it is signed in"*, about 45 words. Reduce it to "setup writes `triage:` where one of your agents can triage, and says so where none can". That keeps the fact a reader acts on (a big ticket waits for you without one). After that, look at `:5`'s second sentence and `:40`.

Leave `:36` and its link to `reference.md` alone; the ticket puts that page out of scope.

## Edges

- **The Chinese page (`doc/zh/when-it-fails.md`)** stays untouched. `scripts/zh-status.ts:3` says *"a translation that is behind is a fact about a page, never a failure"*, so no check goes red because of it.
- **Null or unknown value:** a recipe with no `acceptance-red` judge is the "otherwise" in the Who cell, decided above.
- **Restart, two runs at once, pause, retry:** none apply, because this is a prose change.

## Checks

Run `pnpm lint` (it scans `doc/`, including links, so `acceptance.md` must resolve), `pnpm typecheck` and `pnpm test`, plus the word count above. Nothing here needs `pnpm test:integration`.
