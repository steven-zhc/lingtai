# #1589 — the shape

## What already exists: build on it, don't rebuild it

- **The name.** `prName(pr, codeHost)` is in `packages/domain/src/pr.ts:656`, and its comment states the rule: *"opened on the host → `PR #5`; the draft → `Next PR`; submitted and not yet opened on a GitHub project → `the PR being submitted`; otherwise `PR 3`"*. Every sentence this ticket touches calls it. Don't add another formatter. The board's `prName` (`apps/board/src/lib/pr-board.ts:204`) belongs to #1588, so leave it alone.
- **The lookup.** `prByAddress(project, id, store)` is in `packages/project/src/pr.ts:593`. It returns `{ kind: 'pr', n, by: 'host' | 'n', alsoN? }`. Its comment says: *"When both match the host wins and `alsoN` names the PR the number used to mean … A failed read is the error, never `none`."* The ticket's §3 and its "both match" edge are therefore decided in code already. The CLI calls it with `String(target)`, because `--pr` stays `Flag.Int`. It never returns `next` for an integer.
- **The code host.** `prHostOf(recipe)` is in `packages/conductor/src/pr.ts:248`. `packages/conductor/src/pr-sync.ts:393` repeats it inline. `packages/project` and `packages/setup` cannot import the conductor, so in those packages use `remoteOf(recipe) === null ? 'github' : 'none'` (`packages/recipe/src/settings.ts:436`). That is the same expression `CodeHost`'s comment says is *"repeated here (domain must not import the conductor)"* (`domain/src/pr.ts:650`).

I could not find ADR 0131 §10's wording in `doc/decisions/0131-a-pr-goes-from-draft-to-merged.md`: a grep for *one id*, *internal* and *`--pr`* finds nothing. The decision on record is therefore `prName`'s and `prByAddress`'s comments plus the ticket. Nothing here contradicts an ADR. If §10's text turns out to be missing, adding it belongs to #1590, not to this ticket.

## Decisions the ticket leaves to the implementer

### 1. The drain carries the code host from where the walk starts, and renames from the read it already makes

- `PrPorts.walks` is `Map<string, { project; n }>` (`conductor/src/pr.ts:88`). `servePr` sets it right after `readPr` (`:1095`).
- `walking()` re-reads every PR at drain time (`:1503-1512`). When that read fails, all it has is `{ project, n, step: null, unread: true }`.

Change it like this:

- **The map entry.** Widen it to `{ project, n, codeHost, name }`.
- **Where it's filled.** `servePr` fills it in. It already holds `state`. It gets `codeHost` with one `ports.recipe(project)` read, before `walks.set`.
- **A failed recipe read.** The walk doesn't start. That is already what a failed `readPr` does there. A walk that can't read its recipe can't do anything useful anyway.
- **The name in each case:**
  - `walking()` names a PR it can read with `prName(state, entry.codeHost)`. This matters because the name changes mid-walk: *the PR being submitted* becomes `PR #5` once the open step records the host.
  - When the read fails, it falls back to `entry.name`.
- **`PrWalking`.** Gains `name: string`. `describeWalks` (`apps/cli/src/daemon.ts:236-241`) prints `${w.name} of ${w.project}` and never `w.n`. Keep `n` on the type, because the daemon keys on it.

The result is that nothing reads the recipe during a shutdown, which is what the ticket's Watch-out asks for.

### 2. Conductor log lines get the name from the state they already hold

Don't read the recipe inside a `catch`: a failed read there would replace the log line it was meant to decorate. Go site by site:

- **`pr.ts:423`** sits inside `state.host !== null` (`:418` reads `state.host.number`). Use `prName(state, 'github')`, or simply `PR #${number}`.
- **`pr.ts:669`** (the CI read) and **`pr-summary.ts:237`**: pass a `name: string` down from the caller. For `pr-summary`, check its caller chain when you thread it. `servePrWalk` (`pr.ts:1101`) has `state`, plus the `codeHost` that `servePr` now reads.
- **`pr.ts:1148`** (`pr resume`): `servePendingPrs` holds `pr`. Read the project's recipe once per project, next to the `listPrs` it already does, and name each PR from that.
- **`pr.ts:1271`** (`learnOnePr`): it reads `ports.recipe(project)` on the next line (`:1272`). Move `say` below that line and build it from `prName(state, prHostOf(recipe))`.
- **`conduct.ts:3308` and `:4013`/`:4069`/`:4072`:**
  - `attemptCut = { branch, pr: open.n }` (`:3309`). Add `prName: prName(open, prHostOf(recipe))`. `recipe` is in scope at `:3301`.
  - The three `log` lines use `attemptCut.prName`.
  - The skip at `:3308` uses `prName(open, …)`. For a PR that is still `requested` this reads *the PR branch of the PR being submitted is not on the remote yet*, which is correct.
  - `attemptCut.pr` stays an `n`: it is the internal key.

### 3. The backlog names PRs from a read, and a failed read fails the listing

- **`describeEntry`** (`apps/cli/src/backlog.ts:81`) is pure and has only `subjectOf(e).n`. Give it the PR's name the same way it already takes `title` from `task_view` (comment at `:73-78`: *"so it is passed in … and `null` when no card answers for it"*).
  - The listing at `:212` reads the PRs its entries name, with one `listPrs` and one `world.recipe` per project.
  - A failed read fails the command. The ticket's edge says *"a failed lookup is a failure, never no PR"*, and I am applying the same rule here.
  - A PR stream with no events (reset log) is named `a PR of <project> that the log no longer holds`, never by its `n`.
- **`packages/conductor/src/backlog.ts:148`/`:155`:** `pr` is already passed in (`:140`, `Pick<PrState, 'branch' | 'main' | 'prBranch' | 'host'>`).
  - Widen the `Pick` to include `n | status | openedWithoutHost`, and add a `codeHost` parameter. The accept path at `:345-356` reads the recipe for it.
  - Line `:155` becomes `- PR: ${name} (\`${prBranch}\`, \`${stream}\`)`. Drop the `code host #N` part, because the name now carries that number. Keep the stream id: it is internal, and out of scope.
- **Line `:353`** is a failure, and it happens before any PR state exists. Write `the PR's stream (\`${prStream(project, prn)}\`) could not be read`, which uses the stream id the scope allows.

### 4. `change.ts` takes the code host as a parameter

`modeSwitchMessage` and `modeSwitchRefusal` (`packages/project/src/change.ts:79`, `:107`) gain a `codeHost: CodeHost` argument. The three callers that pass it are `change.ts:194`, `apps/cli/src/first-project.ts:810` and `packages/setup/src/project-list.ts:799`.

- **Which recipe.** Each caller computes `codeHost` from the recipe as it stands before the switch. The open PRs were opened under that recipe, and the switch being refused is from team to solo, not a change of remote.
- **Line `:87`** becomes `${prName(pr, codeHost)} is open…`.
- **Tests that move.** `change-recipe-mode.test.ts:204` and `setup/unit/project-list.test.ts:327` call it with `[]` PRs, so they only gain the argument.

### 5. `--pr` in `prRequestVerdict` (`apps/cli/src/pr.ts:378-403`)

- **Resolution.** When `target !== null`, call `prByAddress` and then `prs.find(pr => pr.n === address.n)`.
- **`none`.** Refuse with `${project} has no PR #${target}` when `prHostOf(recipe) === 'github'`, and `${project} has no PR ${target}` otherwise. That is the number as the person would have seen it.
- **Found but not askable.** A PR that is found but fails `askable` (merged with no catch-up waiting, closed) is refused by name: `${prName(pr)} is ${pr.status}; there is nothing to ${ask}`. Today it gets the generic *"has no PR open"* at `:397`, which would be untrue here.
- **`alsoN`.** Appended to `accepted` and `refusal` details as one extra sentence: `` `--pr ${target}` used to mean ${prName(prs.find(n === alsoN))} ``. Also add `extra.alsoMeant: { n, name }` for `--json`.
- **Subjects.** `subject` at `:401` and `:493` (`prSummaryVerdict`) becomes `${project} ${prName(pr, codeHost)}`.
- **Submit.** In `prSubmitVerdict` (`:283`, `:290`, `:314`) the subject becomes `project`, and the ticket's own wording goes in the detail. The refused branch at `:283` also uses subject `project`.

### 6. `lingtai pr`'s `--json` (`pr.ts:226-260`)

`ended` and `pr` each gain `name`. `host` is already there as `PrState.host`, which is `{ number, url } | null`, so check that it serialises as written and don't add a second key. `n` stays.

Add one line to the usage at `commands.ts:150`: *"`--json`: key a PR on `host.number`; `n` is Lingtai's internal number"*.

The catch-up lines from #1371 (`:195-199`) appear in the text only. They are not in the JSON today, and this ticket doesn't add them.

## Edges the ticket doesn't settle, settled here

- **The name changes during a drain.** The name comes from the drain's own read when there is one, and from the walk's start when there isn't. Two lines in one drain can therefore show a PR under two names (*the PR being submitted*, then `PR #5`). That is accepted: each line is true when it is printed.
- **A recipe that gained a remote while a walk ran.** The walk keeps the `codeHost` it started with until it ends, just as a daemon keeps its code (CLAUDE.md, *"A running daemon holds the code it started with"*).
- **`openedWithoutHost`.** It is set in `reducePr` (`domain/src/pr.ts:414`), so a PR opened under `host: 'none'` stays `PR n` after GitHub is added. Nothing in this change sets it. The ticket's *"gained GitHub later"* edge is covered by `prName` as it stands.

## How it's checked

Everything is unit-level. None of it needs `pnpm test:integration`.

- **`apps/cli/unit/`:** tests on `prReport`, `prSubmitVerdict` and `prRequestVerdict` with a memory store. That is the existing pattern; find the current `prReport` test and extend it.
- **`describeWalks`:** a test with a `name` that differs from `PR ${n}`.
- **`pr.ts:1271` (`learnOnePr`):** pins `pr sweep comic-r4 PR #5: …` through a captured `ports.log`. This stands in for the ticket's *"daemon log line names it `PR #5`"*. For `pr-summary.ts:237`, pass a `name` and assert that the line contains it.
- **`modeSwitchMessage`:** two cases, `{host: {number: 5}}` → `PR #5 is open` and `{host: null, n: 3}` under `'none'` → `PR 3 is open`.
- **The ticket's `git grep`:** run it last. `pr-sync.ts:394-396` will match. That `PR ${n}` is what the code *recognises* in older catch-up subjects, not something it prints, and #1586 owns it. Say so in the commit body instead of rewording it to slip past the grep.
