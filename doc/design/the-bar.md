# The board's bar, weighted

**Status** built · 2026-09-10 · `#134` · revised 2026-11-06 · `#953` · the place line and keys 2026-11-20 (0.16) · no headline, stale code a dot 2026-11-21 · a picture at
`claude.ai/code/artifact/f57ced9e-f1a4-4405-8d55-01e76ee7c562`

## The bar is a frame and a row; the reading is in a footer

The bar answers two questions, *is anything waiting on me?* and *is the system
doing what the code says?*, and carries only what a person acts on. It is a
**frame** that is the same on every page and a **row** that is the page's own.

- **The frame** is `Lingtai` at the left, which is the way home (it goes to the
  project's page), and `Report` at the right (`apps/board/src/app/bar.tsx`), marked
  current on `/report`. The frame does not grow either: a second destination
  beside `Report` has to be argued here the way a fourth object is.
- **The row** is two objects: **the filter and health.** The rule
  below, *a chip is not free and the row is the unit*, governs the row.

The row's objects:

- **The filter** is one control: the project in view, with a row per
  repository in its menu, each carrying its own `recipe` (#948), and *add a repository* last (#972).
  `recipe` is not an object of its own.
- **Health** is silent when well: a green dot and nothing else. When it is
  not, one sentence names the fault and the command that fixes it
  (*3 runnable and nothing is conducting · `lingtai daemon`*, written bare as
  every other health sentence writes its command). **Stale code is the one
  fault that turns the dot and writes no sentence** (2026-11-21): *daemon 89
  commits behind · `lingtai restart`* is in the dot's title, and `lingtai
  doctor`'s `daemon: currency` still says it. On the bar it was read every
  time `main` moved and acted on only when somebody meant to restart anyway; an
  installed binary never shows it at all. Today's spend joins it
  only when it passes 80 % of the day's ceiling (*today $120 + ~$45 of $200*,
  in the fail colour, never amber), because that is the one reading a person
  then acts on. Reported and estimated stay two figures, never one sum
  (`packages/conductor/src/day-ceiling.ts`).
- **There is no headline** (2026-11-21). The count waiting on you was one,
  in amber, linking to the column; it was drawn only on `/`, where the Waiting
  column's heading already says the same number in the same amber, so it was
  the argument the next point makes for every other count. The bar now wears
  no amber at all.
- **The counts are not on the bar**: each column carries its own, so *2 queued
  · 3 running · 65 landed* was the same numbers twice. *nothing waiting on you*
  goes for the same reason.
- **A project switch draws the bar and the columns' frame at once.** The paused
  chip, the health dot, the filter's summary and each column's
  count are the loading pulse until they answer; the project actions, the
  filter's menu and the banner are absent until they do.

**The footer** holds the reading, which is looked at and not acted on
(`apps/board/src/app/footer.tsx`): today's spend against the ceiling as a meter
of two segments, reported and estimated, written as two figures
(*$26.15 + ~$22.03 of $200*, unknown said and never $0, the whole sentence on
hover); on `/`, how many landed, as plain text; the projections' currency in
faint type; one tip about the page, in the middle (#1992); and the home, last.
**The tip never moves by itself**: it is picked after mount, so the server draws
none, and again only when the path changes, so a data refresh or an append keeps
it; it is hidden under 1000 pixels so it cannot wrap the footer. **It carries no links.** `/landed` is reached
from the Landed column's count on the board, the report from the bar, a card
from its title, a repository's recipe from its row in the filter. Spend is a
part of `/report`, and the recipe's pass limits are on the recipe page.

**Why `Report` is on the bar.** The operator's choice of 2026-11-06: the report
is the one page a person goes to on purpose. Everything else is glanced at (the
bar, the footer) or reached from the thing it is about. A link to a page you
visit on purpose is not a reading, so it does not belong in the footer, and a
frame destination is not a fourth object in the row.

**Why the home is in the footer.** Two boards on two homes were told apart by
remembering which terminal was which, so the home is shown and never assumed
(#767). Once `Lingtai` is the link home on every bar, the brand is a control.
The home is a fact that never changes while the page is open, which is the
definition of a reading, so it goes where the reading is: the footer's last
item, whose prop is required so no page can drop it.

**⌘K** opens one search over projects, recipes, tickets and pages. It is a
key, not an object on the bar.

The mock agreed with the operator is
`https://claude.ai/artifact/4YVX98CsnwU8MSTcKZ3pTw` (`bar.html`).


## Every one of them earned its place, and nobody looked at the row

`#81` split a sum nobody could act on into its parts. `#84` separated a repair's
spend from the work's. `#86` made an empty board say *whose* emptiness it is.
`0025 §2` put the spending default on screen because a default that spends money
invisibly is one nobody can audit. `#64` and `#98` each added a health chip.

Every argument is sound. **The row is the thing none of them was about** — and a
bar where everything is emphasised is a bar where nothing is.

This is the shape `actions.ts:29` has too: a set that is only countable from one
side, added to one element at a time from the other.

## And one chip breaks a rule stated 23 lines above it

```tsx
// apps/board/src/app/page.tsx:648
{/* Amber for the same reason the lane is amber: it is reserved
    for "a human is the thing being waited on". */}
<span className={`chip ${waiting > 0 ? "sig" : "idle"}`}>
```

```tsx
// apps/board/src/app/page.tsx:672
<span className="chip sig">${cost.repair.toFixed(2)} answering</span>
```

Amber, for money. A second amber dilutes the first, which is the entire reason
the palette carries the rule.

## What a bar is for

**It carries what changes what you do next.** Read in a glance, repeatedly,
while working on something else. Two questions, and no third:

- *Is anything waiting on me?*
- *Is the system doing what the code says?*

| | | |
|---|---|---|
| `1 waiting on you` | **stayed, as the headline, until 2026-11-21** | then removed: on `/` the Waiting column's heading says it, and no other page drew it |
| `daemon N behind` + `current` | **merge into one health** | one dot, and a sentence only when it is red — two chips for two independent facts is two things to learn to read |
| `10 queued · 1 running · 45 landed` | **stays, unboxed** | a box says *this is a thing*; this is a reading. Kept as parts — `#81` stands |
| `$488.52` · `$81.83 answering` | **to a page** | neither changes what you do in the next minute, and a running total you cannot act on is a number you learn to stop seeing — after which it is not there when you do want it |
| `<project>: rounds ×N` | **to the recipe view** (`/p/<project>/recipe`, built by `#218`) | 0025 §2 wants it visible and is right; **visible is not permanently on screen**. It is a setting that changes about once a quarter, it is already in `lingtai status`, and it is a chip per project on a rail meant to be read in a glance |


## The rule to keep

**A chip is not free, and the row is the unit.** Anything added here has to be
argued against the two objects that are there, not against the empty space
beside them, which is the argument none of the six tickets above was asked to
make. The frame is held to the same rule.

**The sandbox is part of health, from 0.14 (S9c, [0.14.md](../milestone/0.14.0/0.14.md)).** The
sandbox's state is a shield drawn immediately before health's dot on the home page's bar, with no
text: the selected project's state, or the worst across all projects. It is not a fourth object but a
part of health, because it answers health's own question, *is the system doing what I configured it
to*; it comes before the dot because the dot is followed by health's sentence and command when there
is one, and a mark after them would move every time they appeared. It carries no figure; its sentence
is its tooltip, and it leads to the recipe's sandbox section. It is on no other page's bar — those
bars have no health either — and on no card or landed row: the state is the project's, so one mark per
ticket says the same thing ten times. The filter's menu keeps a small mark beside each project's name,
the one place projects are told apart; the banners under the bar say *degraded* and *stopped* in words.

**The mode is part of health too, from #1463.** A 16 px icon sits between the shield and the dot: a
git branch for `team`, one line with a dot at each end for `solo`. It is not a fourth object, for the
reason the shield is not: where a ticket's work lands, on `main` or on a personal branch that reaches
`main` only when a PR merges, is part of *is the system doing what I configured it to*. It has no text;
its sentence (`team · lands on steven-zhc/studio; main moves when a PR merges`) is its name and tooltip,
and it leads to the recipe's Mode card. It is `--muted` always, because a mode is not a state and has
no good or bad value. It is on the home bar only, and only with a project chosen; with *all projects*
the bar has none, and each project's row in the filter's menu draws a 14 px one after its shield. It
reads the recipe the board already read (`board.askable`), so it adds no read to a render.

It is in the code in `.rail`, before `<Health>` (`apps/board/src/app/page.tsx`), fed by
`sandbox-slot.tsx` and `mode-slot.tsx`. `apps/board/unit/projects.test.tsx` holds the code to the set
*filter, health*, and `apps/board/unit/mode-mark.test.tsx` holds the order shield, mode, dot.

### An affordance inside an object is not a new object

`paused` and `draining` are not objects either: they are chips, absent whenever
there is nothing to say, which is the property that makes a chip affordable at
all (below). `paused` is now the setup's alone — the conductor-wide pause a
recipe asks for by naming a tier a runtime cannot provide — until the 0.14.0
security epic (#676) makes that a refused recipe for one project; a project's
pause, the day's ceiling and a runtime's usage limit are the banner's, not the
bar's.

`#216` made the argument by adding nothing to the count: a way to act on a list
of things belongs to the list. The filter has been a list of projects since
`#81`, and the `recipe` link on each repository's row in its menu is the living
example. It is the same act, a list gaining its own action, and it is not the
same as a fourth object arriving on a row that is glanced at while you work on
something else. That one still has to be argued for here.

### After the locks (0126)

**The project filter scopes more than the tickets.** It scopes the tickets, the
banner and the project actions: with a project selected, the banner shows the
locks that hold that project, and with none selected it shows them for every
registered project.

**The banner is the one place that says why a project's work does not start** —
a project's pause, the day's ceiling, a runtime's usage limit — each with what
lifts it. It is a band under the bar and not an object on it, so the row stays
at filter and health.

**With one project selected, `Recipe` and `Pause` sit on the right, apart from
`Report`.** `Report` is the window's reading and is there whatever the filter
says; `Recipe` and `Pause` act on the selected project, so they appear with it
and belong to it, as `recipe` on each row of the filter's menu does. Each menu
row carries its own `recipe`.

### 0.16: the filter becomes the place line, and the keys go everywhere (decided 2026-11-20)

A team project has two boards, tickets and PRs ([0130](../decisions/0130-a-project-is-solo-or-team.md)
§5), so the bar has to say which one you are on and get you to the other. Chosen
over a left rail of icons, a dock, a drawer, stacked boards and a project home
(mocks: `doc/milestone/0.16.0/team-mode/nav-styles.html`, `nav-final.html`):

- **The filter becomes a breadcrumb, `Lingtai / <project ▾> / <views>`.** It is
  still one object — *the place* — and reads as one sentence. The project's name
  opens the same menu the filter opens today (every project, each row's
  `recipe`, *add a repository* last). The views after it are part of the place,
  not objects of their own, by the rule above: *an affordance inside an object is
  not a new object*.
- **The views are `Tickets · PRs · Recipe`.** `PRs` appears for a team project
  only; `Recipe` moves here from the right, beside the views it configures. With
  *All projects* there is only `Tickets`: a PR is one project's branch.
- **What waits on you on the PR board is a count on `PRs` itself**, in the
  fail colour and never amber, as the Tickets board's is the Waiting column's
  heading.
- **Search is a visible field on the right, `Search ⌘K`**, beside `Pause` and
  `Report`; ⌘K (#908) was a key nobody could see.
- **At most four views on the line.** A fifth goes into a `More ▾` at its end,
  and a new view starts there until it has shown it is used — the line's
  limit is the point, the same restraint as *a chip is not free*. A rail of
  icons was the other finalist and was turned down for exactly this: it takes
  a new view for free, and a tool that grows that way ends up overwhelming.
- **Keys are few and never announced.** `⌘K` searches (#908); `#` anywhere
  outside a field opens it with `#` typed, for a ticket or PR number; `G T`
  tickets, `G P` PRs, `G S` switch project. Nothing pops up to teach
  them: the palette lists its keys in one line at its foot, and each
  control's tooltip shows its key. A key is never bound while focus is in a field. More keys (moving
  between cards, a PR's stack, a list of them all) are in
  `doc/milestone/later/keys.md`.

```
Lingtai / chapter-garden ▾ / Tickets  PRs ❶  Recipe   ●     [Search ⌘K]  Pause  Report
```

**Every page draws the place line, and no page carries `current` (decided 2026-11-26, #1499):**

- **Project pages:** `Lingtai / <project ▾> / <view> [/ <object>]`. `/landed` is
  `… / Tickets / Landed` with Tickets selected, and `/backlog` is `… / Backlog`
  with **no view selected**: Backlog is hidden from the views until its logic is
  decided. With *all projects* the only view is `Tickets`.
- **Global pages:** `Lingtai / <page> [/ <step>]` — `Lingtai / Report`,
  `Lingtai / Setup / Repository` — with no project menu and no views, so `G P`
  and `G S` have nothing to open there. The crumbs are text: there is no `/setup`
  page to link to.
- **`Report` stays on the frame**, marked current on `/report`.
- **There is no Setup button.** Setup is reached through the flow: the project
  menu's *add a repository*, `lingtai init`'s link, the home's GitHub App
  prompt, ⌘K.
- **No bar carries `current`**: the `current` rule below now holds on every bar,
  and the health dot says it. A page's currency is its footer's.
- **No `Recipe` button on the right** of these pages: it is a view.

## What it looks like now

```
◆ Lingtai / lingtai ▾ / Tickets  PRs  Recipe   ●        Search ⌘K  Pause  Report
Today ▮▮▯ $26.15 + ~$22.03 of $200 · 65 landed · projections current · home ~/.lingtai
```

One line at 1440. Nothing wrong is quieter still: the dot is green and says
nothing.

Where the facts that left the bar went:

| | |
|---|---|
| `$488.52` · `$81.83 answering` | `/report`, off the bar: the window's spend by purpose, which a chip could never have carried. Today's figure stays in the footer |
| `<project>: rounds ×N` | `/p/<project>/recipe`, the view the row above named (`#218`): the whole recipe as `lingtai status` reads it, every value beside the file it came from, reached from the filter |
| `current` + `daemon N behind` | one dot (`health.tsx`, reduced by `lib/bearing.ts`). Green and silent when both are true; the sentence and the action when the board is not current, and stale code turns the dot with its sentence in the title only (2026-11-21); and whichever fact is not the headline stays in the title |

`paused` (the setup's pause only) and `draining` are still chips and still
amber-free, because both are already absent when there is nothing to say. `recipe` in the filter is the same
property, and `#218` is the second ticket asked to make `#216`'s argument.

**A destination that is not built is a fact deleted.** The row above was right
that `rounds ×N` does not belong on a rail glanced at every few seconds, and for
a fortnight the consequence was that 0025 §2's *visible* meant a terminal —
worse, since `0046` §3 had by then moved the recipe to `~/.lingtai/` where a
clone does not show it either. **Moving a fact off the bar is only finished when
somewhere else is showing it.**

**The claim is about the bar, and only the bar.** A card still wears the accent
where a card has earned it — the `waiting` lane's own heading, an answering
round's `pill sig` (`#84`), an open question. Cards are read one at a time and on
purpose; the bar is glanced at while you are doing something else, and it is
that difference, not the palette, that makes a second amber cost something here
and nothing there. `apps/board/unit/bar.test.ts` asserts the scoped version:
nothing that can render inside `.bar` paints with `--signal`.
