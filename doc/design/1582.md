## Design note for #1582: one *already in* line per `main` dot

### Where the change goes

The whole change goes in `foldWith` (`apps/board/src/lib/pr-branches.ts:652-711`). Add a second pass over `out`, beside the bare-sha pass at `:685-698`. Don't put it in the merge loop at `:670-674`. That loop only compares a new line with the **last** line (`const last = lines[lines.length - 1]; if (last?.text === l.text) …`). A dot can carry another line between two *already* lines, for example a `merged` line, which `foldedKind` keeps green at `:637-638`. A rule that only checks the last line would miss that case, and the ticket asks for "lines on one `main` dot that are both *already in* lines". `foldCommits` has one caller, `pr-branches.ts:588`, so nothing outside this drawing is affected.

### The new pass

For each node in `out` whose `lane === 'main'`, whose `sha !== null`, and which has at least two *already* lines for its sha:

- Keep the **first** *already* line, in the place where it sits now.
- Set that line's `walks` to the union of the walks of every *already* line on the dot.
- Drop the other *already* lines.

"First" means first in the order of the `lines` array. Lines are appended in log order (the doc comment at `:21` says *"the events that happened at it are its lines, in log order"*), and walks are numbered as they start (`w.n = walks.length + 1`, `:347`). So the first *already* line is always the earliest walk's. When walk 1 is among them, it is the *already in your branch* line. Don't sort by walk number; array order already gives the ticket's rule.

Leave `tone` as the first line's. Neither *already* line sets one (`:388-394` passes no `tone`).

### Run it before the bare-sha pass

Today the bare-sha pass moves the bare line's walks into `named`, which is the first line that mentions the sha (`:690`). If the collapse runs first, `named` is the line that survived the collapse, and the bare walks join one line. If the collapse runs second, the result is the same, because the bare walks went into the first *already* line, which is the one kept. Run the collapse first anyway, so the bare pass never sees a line that is about to be removed.

### How a line is recognised as an *already* line

Lines are plain strings: `BranchLine` has only `text`, `tone` and `walks` (`:22-27`). Recognise them by text, the same way the bare-sha rule does (`l.text === word`, `l.text.includes(word)`). But don't write the string a second time:

- Lift the template at `:391` (`` `${short(d.mainCommit)} — already in ${w.n === 1 ? 'your branch' : 'this PR'}` ``) into one helper next to `short`.
- Add a predicate beside it that tests the prefix `` `${short(sha)} — already in ` `` against the dot's own `sha`.

This keeps the producer and the recogniser in one place, so a later rewording can't leave the fold matching nothing.

Don't add a field to `BranchLine`. It is exported, and the layout code reads it at `shownLines`, `:786-791`.

### The cap

The cap needs no change. The filter at `:596-597` keeps a line when `l.walks.some(walkKept)` and keeps the dot when any line is left. If the surviving line carries the union of all the *already* lines' walks, it outlives walk 1 being capped. Mixing the union up is the one way to break this. Union **every** removed line's walks into the kept line, the same as `bare` at `:692`, not only the next one's.

The kept text stays *already in your branch* even when walk 1 is capped off. The ticket decides this: the text "does not change as walks are added".

### Fixtures, in `apps/board/unit/pr-branches.test.tsx`

1. **The Foundry case.** Copy the events from *a pr-fix landed after a merge back* (`:365-386`, which already has two `sync('already', '590940cdddd', …)` walks). Assert the `main` node for `590940cdddd`:
   - `lines.map(l => l.text)` equals `['590940c — already in your branch']`.
   - `lines[0].walks` contains 1 and 2.

   Run `expectNoCollisions(layoutBranches(m, 1000))` on it.
2. **The cap.** `WALKS_SHOWN` is 3 (`:91`). To make `drop = 1` at `:591`, the fixture needs **four** walks. Walk 1 and at least one later walk sync `already` over the same sha. Assert that the dot is still drawn, has one line, and that the line's `walks` include a walk above 1.
3. **Walk 1 not among them.** Walk 1 syncs `clean` over another sha. Walks 2 and 3 sync `already` over one sha. Assert one line reading *already in this PR*.

The existing tests at `:591-601` and `:365-386` must stay green without changes. In `:591-601`, the bare `dcce6cd` line from the clean sync's `syncNode` is still removed by the bare pass, and the one *already* line has no partner to collapse with.

### Verification

Every check here is unit-level: `pnpm typecheck` and `HOME=/nonexistent pnpm test`. Nothing in this change needs `pnpm test:integration`.

The 1440px visual check needs the production build. If comic-r4 isn't reachable, a fixture page counts. What settles the Foundry case in the log is comic-r4's PR stream: two `BranchSynced` events with `how: 'already'` and the same `mainCommit` (`5134df6…`), in two different `PrInProgress` walks.

### ADRs

No ADR is touched. The rule "one dot per commit, its events as its lines" lives in the code comment at `:640-646`. This change extends that rule and doesn't contradict any accepted decision.
