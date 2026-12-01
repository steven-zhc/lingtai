## Shape for #1602: the implement and review agents, in setup's words

The ticket's line numbers are from `cab3f7627`. At this worktree's HEAD (`f2ea72e62`) the same sites have moved by about +20 lines in `project-list.ts`. The current lines are cited below. Find each one by its string, not by the old number.

### The one change that is not just new words: the findings row reads the implement agent

Today the findings view reads two things, the judge and the rounds (`packages/setup/src/project-list.ts:1768–1778`). The judge is the only runtime the row names. The new sentence names both the implement agent and the judge, and they can be different runtimes. With an implement-only writer (codex, copilot), the judge does not follow the writer. The diff form's comment says so: *"The judge goes with an implement-only writer: say so, not that the writer is gone back to (#1540)"* (`:1787`). So `go back to the writer (${v.judge})` has been printing the judge's runtime under the writer's name. The new words fix that, but only if the view carries the implement agent.

- Add `implement` to the view's return. Read it with `agentPresentation('implement')(v).agent` (`project-list.ts:643–649`). That is the same reader the implement-agent row uses, so the two rows cannot disagree. It also has the same fallback to `runtime.agent` when `implement:` names no agent. Do not read `ctx.answers.writer` here. `read` runs on the starting view too, for `before` (`project-list.ts:614`), and the starting view has no answers.
- Format, with `I` for the implement runtime, `J` for the judge runtime and `n` for the rounds:
  - **Agent judge, n > 0:** `sent back to the implement agent (I) up to n times — a judge (J) decides each time`
  - **Agent judge, n = 0:** `never sent back — a judge (J) can restart the attempt or hand the findings to you`
  - **No agent judge, n > 0:** `sent back to the implement agent (I) up to n times — a person decides each time`
  - **No agent judge, n = 0:** the ticket does not decide this. The decision here is `never sent back — a person decides what happens to the findings`. Today that case reads `no agent judge` whatever the rounds are (`:1781`). Without a judge, findings stop for a person, so "a person decides" stays true, and "never sent back" stays true at 0 rounds.
  - "No agent judge" keeps today's meaning: no `findings` judge at `proposed`, or only a built-in one (`isBuiltInJudge`, `:1772`).
- **The `before → after` form** (`:1786–1793`) builds one sentence from three parts, each diffed the way `judge` and `rounds` are diffed today: `a → b` when the values differ, otherwise the value alone.
  - `I` diffs like the other two. A rerun that changes the writer is now visible in this row. Before, it was hidden behind the judge's name.
  - The tail diffs as a phrase. Judge removed: `… — a judge (claude-code) → a person decides each time`. Judge added: `… — a person → a judge (claude-code) decides each time`. Judge changed: `a judge (x → y) decides each time`.
  - If rounds cross 0 in either direction, do not try to merge the "sent back" and "never sent back" sentences. Print the whole old sentence, ` → `, then the whole new one. That is the one place the sentence-level `before → after` form is cheaper than a per-part diff, and it is rare.
- The entry's `flag: '(derived from the writer)'` (`:1796`) is text a person reads. Change it to `(derived from the implement agent)`.

### The rest is words, and the identifiers stay

- **Row labels:** `'writes'` becomes `'implement agent'` (`:1073`), `'reviews'` becomes `'review agent'`, and `'findings'` becomes `'when review finds problems'` (`:1766`).
- **Question names:**
  - `which agent writes the change` (`:1081`) becomes `which implement agent writes the change`. That matches the prompt.
  - `which model the writer runs on` (`:1207`) becomes `which model the implement agent runs on`.
  - The review question's name becomes `which review agent reads it cold`.
  - `apps/cli/src/agents.ts:191–194, :214, :230` follow, with the prompts word for word as the ticket gives them. Use `the review agent's model` for `:230`.
- **Notes:**
  - `writerNotes` (`:690`): `follows/follow the implement agent`.
  - `reviewerNotes` (`:699`): `the review agent is the same runtime as the implement agent`.
  - `:1288` and its twin `agents.ts:367`: `the review agent runs the implement agent's runtime, on its own default model, unless a model is named here`.
  - `propose-setup.ts:134`: `offered as the implement agent only`.
- **Help:** `apps/cli/src/commands.ts:81–86` and `:584–589`. The flag column stays exactly as it is.
- **Comments** that say "writer" (`agents.ts:335`, `:347`, `project-list.ts:1283`, `:1797`, …) stay. They describe identifiers, and the Done-when grep excepts them.

`propose-setup.ts:134`'s sentence is also `RuntimeOffers.line` and `notOffered[id]`. Those also reach the `passedOver` notes under the implement-agent row (`project-list.ts:671–672`). It may reach the board's setup page through `proposeSetup`, which `apps/board/src/app/setup/repository/read/page.tsx:10` names. If it does, the board starts printing the new sentence. That is intended (#1601 already uses `implement agent` / `review agent`, `461047b2d`), and it is not scope creep into #1601. Say so in the PR. Its tests (`packages/setup/unit/project-list.test.ts:733`, `:748`, `packages/setup/unit/propose-setup.test.ts:256–257`) match on the substring, so they need the new substring.

### Tests that move

- **Golden fixture:** `apps/cli/unit/init-golden.fixture.json:6` is one string. The new widest label, `when review finds problems`, is 26 characters against 20 for `conflict resolutions` today. `drawGroups` uses one column for every group handed in (`apps/cli/src/setup-card.ts:175`: *"The column is the widest label of the groups handed in, plus two"*). So every row of that fixture moves 6 columns right, notes included (`:184`), in every group, not only `each attempt`.
  - Regenerate the string by running the test and copying the drawn output.
  - Then read it back. The findings line should read `sent back to the implement agent (claude-code) up to 6 times — a judge (claude-code) decides each time`, and the review-agent note should read `the review agent is the same runtime as the implement agent`.
- **`packages/setup/unit/project-list.test.ts:1503`** and the `setupRows` / `renderSetupCard` tests get the new text exactly. Add one case per findings form, including the no-judge 0-rounds form decided above and a rerun whose implement agent changed. Keep exact equality where a test already has it, as the ticket's Watch-out says.
- **`apps/cli/unit/cli-doc.test.ts`:** run `pnpm docs:cli` after `commands.ts` changes. It writes `doc/cli.md` and `doc/cli.json`, and both are committed in this diff.

### Checks

- Every claim here is checkable by unit tests: `setupRows`, `renderSetupCard`, the golden fixture and `cli-doc.test.ts`. Run `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test`.
- Nothing here needs `pnpm test:integration`.
- No ADR is contradicted. 0125 §9 governs the drawing, and only its words change.
- The `--json` output is the one place left to grep: `/usr/bin/grep -rn "label" apps/cli/src/*json*` and the `SetupRow` serialisers. If a label travels as a value there, it changes with the rest and the PR names it.
