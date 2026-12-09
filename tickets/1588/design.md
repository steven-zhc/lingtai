# #1588 — shape

## The ADR text this ticket quotes is not in the repository

The ticket says ADR 0131 §10 "decides this already" and quotes *"the draft is **Next PR**, a submitted PR … is **the PR being submitted**, and both are at `/p/<project>/pr/next`."* That sentence is in no ADR. `git grep "being submitted" -- doc/decisions/` finds nothing on this worktree, on `origin/main` or on `origin/steven-zhc/studio`. On PR naming, §10 says only this, under *A PR has two ids* (`doc/decisions/0131-a-pr-goes-from-draft-to-merged.md:318-326`): *"The code host's number (GitHub's `#88`) exists once it is opened, and is recorded beside it. Cards show the code host's number once there is one."* The text lives only in design notes (`tickets/1586/design.md`, `tickets/1550/design.md`).

The rule extends that bullet and contradicts nothing in it. So this change edits 0131 §10 in place and does not add a superseding file. CLAUDE.md: *"A decision that changes is an edit to its topic's ADR"*. `tickets/1586/design.md:64` made the same call for the *Merged* bullet. Add one sub-bullet under *A PR has two ids* covering:
- the four names;
- the `/pr/<host>` and `/pr/next` addresses;
- the old address: the host number wins, a match by `n` redirects, there is no redirect on a project with no code host;
- the closed page naming the PR that took its tickets.

Commit it as its own `0131: …` line.

## One function decides name and address together

`prName` already lives in the domain (`packages/domain/src/pr.ts:656-662`), with the predicate that tells *the PR being submitted* from `PR 3`. Add `prAddress(pr, codeHost): number | 'next'` right beside it, built on the same branches:

| PR | Name | Address |
|---|---|---|
| `host !== null` | `PR #<host>` | `host.number` |
| `status === 'draft'` | Next PR | `'next'` |
| submitted, `codeHost === 'github'`, `!openedWithoutHost` | the PR being submitted | `'next'` |
| anything else | `PR <n>` | `n` |

`prName` and `prAddress` can then never disagree, and one table test covers both.

`prPath(project, target?)` (`apps/board/src/lib/paths.ts:84-85`) takes `undefined | 'next' | { pr, codeHost }` and calls `prAddress`. paths.ts is client-safe and already imports `@lingtai/domain` (`paths.ts:6`, `:11`), so this adds no new import edge.

Callers should not call `prPath` and `prName` separately. Add one board helper, `prLink(project, pr, codeHost) → { name, href }`. Every view object that reaches a page (`where-landed.ts:34`, `:40`, `pr-page.ts:1050-1054`, `task.ts:1044-1045`, `search.ts:170`, the PR-board cards) carries that pair, so no `.tsx` builds a PR href from a number. `page.tsx:605` then becomes `href={where.href}`.

The board's own `prName` wrapper (`pr-board.ts:197-198`) goes. It hard-codes `'none'` and `status: 'in-review'`, which is why a GitHub PR not yet opened prints `PR <n>` today.

The code host is `hostOf(recipe)` (`pr-page.ts:56`). Read it once wherever PRs are read for a project, never per PR.

Ticket line numbers that have moved: the wrapper is at `pr-board.ts:197`, not 185; `queued` is at `:678`; `Draft PR` is at `:683`; the submit answer is at `actions.ts:724`.

## The route: resolve before rendering, redirect only when the address differs

`redirect()` sends an HTTP 307 only if it runs before the response starts streaming. Called inside `Detail`, which sits under `<Suspense>` (`[n]/page.tsx:157-159`), the browser gets a client-side redirect instead.

So `Page` awaits the resolution next to the bar's reads, in the existing `Promise.all` (`[n]/page.tsx:108-122`), and starts `loadPrDetail` with the resolved PR only afterwards. That puts one project-stream read in front of the detail read. `prsOf` is `cache()`d per request (`prs.ts:127`), so using it for both the resolution and the detail costs nothing extra.

Put the decision in a pure function in `apps/board/src/lib/` so the unit suite can reach it:

    routeOf(typed: string, address: PrAddress, prs: PrState[], codeHost) →
      | { kind: 'render', pr: PrState, alsoMeant?: PrState }
      | { kind: 'next', submitted: PrState | null }
      | { kind: 'redirect', to: string }
      | { kind: 'none' }

**The rule that prevents loops is not "redirect when matched by `n`."** It is: **redirect if and only if `prPath(project, {pr, codeHost})` is not the typed path.**

The ticket's table would loop on a GitHub project for a PR opened with `host: 'none'` (`openedWithoutHost`). It matches only by `n` on a project with a code host, so the table says redirect. But its own address is `/pr/<n>`, so it would redirect to itself.

Comparing against the canonical path covers every row of the ticket's table and makes the loop impossible by construction. The test the ticket asks for ("a redirect target never redirects again") feeds each redirect's `to` back into `routeOf` and expects `render` or `next`.

Use `redirect` (307), not `permanentRedirect`. A PR not yet opened redirects to `/pr/next`, and the right target changes once it opens.

**A failed read**: `prByAddress` fails with the error and never with `none` (`packages/project/src/pr.ts:583-592`, *"A failed read is the error, never `none`"*). The page shows `could not be read: <error>` and makes no redirect.

## `/pr/next` on each kind of project

`readPrDetail(project, 'next')` today reads only the draft (`prs.ts:572-590`). The change: look among `prsOf(project)` for a PR with `status !== 'draft'` and `prAddress(pr, codeHost) === 'next'`. If there is one, render it with the numbered-PR branch of `readPrDetail`, which should be pulled into a function that takes a `PrState`. If there is none, render the draft view as today.

- **Project with no code host:** the PR being submitted is `PR 3` at `/pr/3`, so it never matches the search above, and `/pr/next` is always the draft. This follows from "one canonical address per PR". The ticket's *Watch out* is about GitHub projects only.
- **The line under the PR being submitted:** the ticket asks for a line *linking* Next PR, but Next PR's address is the page already on screen. Make it a plain line without a link: *Next PR · k tickets gathering*. While the PR is `requested`, new landings join it (`pr-board.ts:708`), so the line says the draft is empty.

## Both match, and the one case that cannot be reached

In Foundry's case (PR 1 = #2, PR 2 = #5), `/pr/2` renders PR 1. The line under the header names PR 2 as `PR #5`, linking `/pr/5`.

`alsoN` can also name a PR whose address is its own `n`: a project that gained GitHub, whose old `PR 2` (opened with `host: 'none'`) is shadowed by a new `#2`. Its canonical address resolves to the other PR, so it has no reachable address.

Do not invent a second address for it; the ticket forbids two addresses for one page. The line names it without a link. Its card on the PR board links to the shadowed page, which shows the same line. Say this in the ADR sub-bullet as a known gap. It needs a project that switched code host and a host number at or below its highest `n`.

## The closed page

To tell a take-back from a close on the host, fold the PR's events up to, but not including, its `PrClosed`, and check `pending?.kind === 'back'`. The page already holds `events` (`prs.ts:596`). `closeTransition` appends `PrClosed` only while `pending.kind === 'back'` (`packages/domain/src/pr.ts:1070`), and the reducer clears `pending` on the close itself (`pr.ts:514-517`). Folding up to the close therefore reads the reducer's own answer, not a second scan of the event list.

- No take-back pending, on a GitHub project: *closed on GitHub*.
- No take-back pending, on a project with no code host: *closed*. Nothing else closes a PR there, so "on GitHub" would be false.

To link the PR that took the tickets: scan the PRs in `prsOf` with `n` above this one for `tickets[].from === this.n`. The reducer keeps `from` on each entry (`pr.ts:265`); `ticketsHandedBack` sets it to `state.n` (`pr.ts:1081-1086`). Link every distinct holder in `n` order, each by `prLink`, which gives Next PR or the PR being submitted at `/pr/next`.

Only the direct holder is linked. A ticket that moved on again is linked from that PR's own closed page.

Whether a real close went through a take-back is settled by `PrBackRequested` and its seq relative to `PrClosed` on `pr-<project>-<n>`. I can't read the log to confirm one.

## Words that need data the formatter doesn't have

- **History's row formatters** (`history.ts:493-498`, `:516-517`) see one event's data and nothing else. For `Merge waited behind <name>`, the History loader passes a name lookup on the row context `r` (the same channel as `byName`), filled from `prsOf` plus `hostOf` for the projects on the page. An unknown PR reads *another PR*. `ProjectPrHosted` needs no lookup: `PR #${number} opened on GitHub`. `ProjectPrNumbered` becomes *the project numbered a new PR*.
- **The backlog** (`backlog/page.tsx:40`) has only `entry.pr.n`. Its loader resolves the PR with `prLink` the same way. A read that fails says *a PR of <project>*.
- **The submit action** (`actions.ts:724`) answers *the PR being submitted* whatever the project's code host. On a project with no code host the PR is still unopened when the answer is shown, and `prName` with `status: 'requested'` gives `PR <n>` there. Use the literal words; do not call `prName`.
- **Search** (`search.ts:166-176`): `href` comes from `prLink`. Add `#<host>` to `keys`. The `number` badge shows the host number when there is one, and `n` only for a PR whose address is `n`; nothing for `/pr/next`. Today it shows `n` for every PR without a host number (`search.ts:177`).

## What the unit suite can and cannot check

The unit suite can check:
- `prAddress` and `prName` as one table;
- `prPath`;
- `routeOf`, every row plus the no-second-redirect property;
- `prByAddress` against `createMemoryEventStore()`;
- the closed-page take-back read;
- the handed-back holder lookup.

None of those need the integration half.

Two things nothing can check before the merge:
- **That the redirect is an HTTP 307 and not a client-side one.** It depends on where `redirect()` runs relative to `<Suspense>`. Neither `pnpm test` nor `pnpm typecheck` renders a page, and the Next build test (`apps/release/integration/build.test.ts`) does not request this route. What stands in is `routeOf`'s unit tests plus the `Done when` visual check. In that check, load `/pr/<old n>` with `curl -sI` and expect `307` with a `location:` header, not a `200`.
- **The `"use client"` boundary.** `prPath` stays in paths.ts and `prAddress` in the domain, which client components already import, so no new server-only edge appears. The Next build that would catch one runs only after the merge.
