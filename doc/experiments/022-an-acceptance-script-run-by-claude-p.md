# 022 — An acceptance script, run step by step by `claude -p` and Playwright

**Set up** 2026-12-01 · **Run** 2026-12-01 · **Result** on #1547, the script was
red on the base 3 times out of 3 and green on the landing 4 times out of 4. A whole run
took 29–58 s and cost about $0.02. One `check:` misread a value once in 7 runs.
This is step 1 of [design/zh/e2e-acceptance.md](../design/zh/e2e-acceptance.md)
§九, the prototype whose results decide the details of step 2 (the `verify` subsystem).

## Why

The draft settles the shape: a Markdown script of `given:` / `do:` / `check:` /
`look:` lines, written from the ticket; AI picks elements and reads values, code
compares. It leaves the numbers open: how slow one `claude -p` per step is
(§十一 3), whether the board cold-starts fast enough (§十一 5), how hard fixture
data is to prepare, and what it costs. This prototype measures them on one ticket
before any of it is built.

## The case

**#1547** — *a PR closed without merging is in the Merged column, marked closed*.
It changes one page, the page has states a script can read, and its *Done when*
asks for a visual check as well as unit tests.

| | Commit |
|---|---|
| Base | `59d78ab3d` (first parent of the landing) |
| Landed | `be0c6c57d` (`Merge branch 'agent/1547'`) |

The script, [`022/1547.md`](022/1547.md), was written by hand from the ticket's
body alone, the way the acceptance agent would at `design`: two use cases, nine
`check:` lines, one `look:`.

## The harness

[`022/runner.mjs`](022/runner.mjs) (≈300 lines) and [`022/seed.ts`](022/seed.ts):

- **`given:`** runs a named seed function, which appends events to the throwaway
  home's SQLite log. There is no model call.
- **`do: open /path`** is a plain `page.goto`; any other `do:` sends the
  instruction and `page.ariaSnapshot({ mode: 'ai' })` to `claude -p` and gets back
  `{ ref, action }`. The runner performs it with `page.getByRef(ref)`.
- **`check:`** sends only the *description* to the model, never the expected
  value. The model returns `{ value, ref }`, and code checks that the value is in
  that element (provenance) before comparing it.
- **`look:`** sends a screenshot and the question to `claude -p` with the `Read`
  tool and gets back YES / NO / INVALID. It is evidence only, never red or green.
- The model calls are `claude -p --json-schema` with no tools and no MCP servers,
  on the subscription; `check:` and `do:` use Haiku, and `look:` uses Sonnet.
- **The environment** ([`022/env.sh`](022/env.sh), [`022/run.sh`](022/run.sh)) is
  a fresh `LINGTAI_HOME` with `database.store: sqlite` and the board's `next dev`
  on its own port, started under `env -i` so nothing of this machine's Lingtai
  reaches it. Each use case seeds its own project, so the cases share no data.

## Result

| Run | Tree | Result | Wall | Cost |
|---|---|---|---|---|
| base-1 | base | red — but the first `check:` failed for the wrong reason (finding 3) | 20 s | $0.001 |
| base-2, base-3 | base | **red, every PR 2 check for the right reason**: no PR 2 card, no *closed* pill; UC2 cannot click a PR 2 card; `look:` NO | 49 s, 29 s | $0.016 each |
| landed-3 … 6 | landed | **green**, 13 of 13 steps; `look:` YES each time | 37–58 s | $0.019–0.023 |

landed-1 and landed-2 are not counted: they failed on the harness itself, and
those failures became findings 4 and 5. The outputs are in
[`022/landed.txt`](022/landed.txt), [`022/base.txt`](022/base.txt) and
[`022/base-first-run.txt`](022/base-first-run.txt).

Per step, over the six counted runs:

| Step | n | Median | Max | Input tokens (median) | Cost (median) |
|---|---|---|---|---|---|
| `check:` (Haiku) | 38 | 3.5 s | 6.9 s | 3,078 | $0.0006 |
| `do:` with a model (Haiku) | 6 | 3.3 s | 5.7 s | 3,029 | $0.0006 |
| `look:` (Sonnet + Read) | 6 | 3.9 s | 4.2 s | 5,868 | $0.013 |
| `do: open /path` | 12 | 2.0 s | 8.1 s | — | — |
| `given:` | 12 | 1.3 s | 3.4 s | — | — |

The board's cold start (until `/` first answers): **61 s** the first time on a
fresh tree, then **4–19 s** once `.next` held Turbopack's cache. The first visit
to a route compiles it: the click into the PR page took 9 s.

## Findings

1. **A step per `claude -p` is fast and cheap enough; 0.17 needs no resident
   session.** 3.5 s and $0.0006 per check against a ~3k-token snapshot. A
   two-case ticket cost about $0.02, roughly 1 % of an attempt. `look:` is
   two-thirds of the cost; nothing else is worth optimising yet. This answers
   §十一 3.

2. **The script failed where the ticket said, and passed where it was built.**
   On the base, every check about the closed PR was red, and the checks that did
   not depend on it (the column's title, PR 1's *merged* pill) were green. On the
   landing, all were green. With a script written from the ticket, *red on base,
   green on the candidate* held for this ticket.

3. **Extraction is not deterministic: 1 misread in 7.** In base-1, *the title of
   the board's last column* came back as `Merged 1`: the heading's accessible name
   includes its count. Six other runs read `Merged`. One misread like this turns
   a green into a red, and a fix round is bought for nothing. Step 2 has to decide
   between three options: a `check:` vocabulary that discourages `=` on text that
   sits next to counts; retrying a failed check once on a fresh snapshot before
   it counts as red; or two reads that must agree. A failing check is cheap to
   repeat ($0.0006).

4. **Provenance must read `textContent`, not `innerText`.** The column heading
   is uppercased in CSS. `innerText` gives `MERGED`, while the snapshot and the
   model say `Merged`, so a correct read failed the provenance check (landed-2).

5. **"Ready" is board knowledge, not a Playwright default.** `networkidle` never
   happens, because the board keeps `/api/stream` open for live refresh. A click
   on a Next.js `<Link>` changes the address only after the route's `_rsc` fetch,
   which in dev is a compile. Without waiting for it, the check after the click
   read the old page (landed-2). The prototype treats a page as ready on `load`
   plus *the snapshot stopped changing*, and after a click that started an `_rsc`
   request it waits for the address to change. The subsystem has to own a rule
   like this, or the environment has to declare one.

6. **A failed `check:` must not end its use case.** base-1 stopped at the
   misread title, which hid the real defect two lines below. A check changes
   nothing on the page, so all of them should run; only a failed `given:` or
   `do:` leaves nothing to check.

7. **The model cannot navigate by intent; the script named the route.**
   `do: open /p/demo/pr` was a `goto`, not a model call. The acceptance agent will
   need a list of the board's routes (in `e2e/example.md`, or generated from
   `apps/board/src/app`) to write such lines from a ticket that names only pages.

8. **Seeding was easy, and too permissive.** This page folds streams directly:
   it needs no projection rebuild, no git checkout and no GitHub token. The seed
   is ~80 lines, and a `given:` takes 1.3 s. But raw appends can state a history
   the domain never writes. The seed closed PR 2 without handing its tickets
   back to the draft (`recordPrClosed` does both), so the strip read *0 tickets
   in Draft PR*. Seeds should go through the domain's own record functions where
   one exists, and use raw appends only where none does.

9. **`locator.normalize()` is a start for the cache and the export, not the
   answer.** It turned refs into `getByRole('region', { name: 'Merged' })` and
   `getByRole('link', { name: 'PR 2' })`, which can be reused. But it also gave
   `getByText('closed', { exact: true })`, which is not scoped to PR 2's card,
   and `getByText('12-01 23:06 The PR was closed')`, which carries a timestamp.
   A cached step must stay inside the container its description names, and must
   not keep text that changes from run to run.

10. **Cold start is acceptable for 0.17 locally; inside an attempt it will be
    the slow end.** An attempt's worktree starts with no `.next` cache, so expect
    the ~60 s first start every time. A built board (`next build` once, then
    `start`) would trade it for a build. Measure that in step 2 before choosing.

## What it changes in the plan

For step 2 (the `verify` subsystem), beyond what §五 already lists:

- **Readiness** is a strategy the environment supplies: load, a stable snapshot,
  and the client-navigation wait (finding 5).
- **Failing checks are retried once** on a fresh snapshot before they count as
  red (finding 3). Every check in a use case runs (finding 6).
- **Provenance reads `textContent`** (finding 4).
- **Seeds call domain record functions** (finding 8). The acceptance agent's
  prompt gets the route list (finding 7).
- **Cache keys are scoped locators with volatile text rejected** (finding 9).
- **Playwright 1.65's `ariaSnapshot({ mode: 'ai' })`, `getByRef` and
  `normalize()` replace the snapshot code §六 planned to take from Stagehand.**
  Whether its `act` / `extract` prompts are still worth taking is §十一 10's
  reading.

## Not measured

- **A forward run.** The script was written knowing the ticket had landed. Its
  wording was not tuned on the landing, but nothing here shows how an agent
  writes one at `design`.
- **The acceptance agent.** It did not exist here; the script was written by
  hand.
- **A page with input.** No `fill` or `press` step was run.
- **The built board's start time** (finding 10).
- **Rate and subscription limits** under many calls (§十 *订阅条款*): one run
  makes about 10 `claude -p` calls.
