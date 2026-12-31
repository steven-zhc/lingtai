# The board's style

**Status** decided 2026-11-25 · being built (the style-unification tickets) ·
the colours are `apps/board/src/app/globals.css` `:root` and its dark block

Every page of the board draws its text, headings, cards, links, buttons and
titles one way. This is that way. A page that needs something not here argues
for it here first; it does not add a sixth button or a ninth font size in its
own corner of `globals.css`. The PR pages were built from their own mocks and
carried their own sizes, colours and radii for a release (#1319, #1320): that
is the failure this document exists to stop.

## Colour

Colours are the variables in `:root` and nothing else (#1444). A rule never
names a hex, `rgb()` or `hsl()` value; a new colour is a new variable with a
light and a dark value. Teal (`--accent`) is structure, amber (`--signal`) is
*a person is waited on*, and `--pass`, `--fail`, `--held` are verdicts.

Dark mode separates three layers, as light mode does: the page
(`--ground #0c1316`), a column or lane (`--surface-2 #0e181b`), and a card or
panel on it (`--surface #18262b`, border `--rule #2e434b`, a control's border
`--rule-2 #3a525b`).

## Type

Seven sizes for text, and one for display figures, each a variable in `:root`:

| variable | size | for |
|---|---|---|
| `--fs-2xs` | 10px | metadata in mono: ids, times, costs, hashes |
| `--fs-xs` | 11px | section headings, small buttons, tags |
| `--fs-sm` | 12px | card titles, buttons, secondary text |
| `--fs-md` | 13.5px | body text (the `body` default) |
| `--fs-lg` | 16px | a card's own large title |
| `--fs-xl` | 20px | an object page's title |
| `--fs-2xl` | 28px | a large figure inside a panel; an error page's title |
| `--fs-display` | 56px | a display figure only: `/landed`'s day, the report's hero numbers, an empty *Waiting on you* |

No `rem`, `em` or fractional size, and nothing under 10px. A size between
steps rounds to the nearest, and a tie goes up. Sans
(`--sans`, IBM Plex Sans) for words; mono (`--mono`, IBM Plex Mono) for things a
machine wrote: ids, hashes, commands, counts, times.

## Section headings

One rule for the heading over a lane, a block or a panel, on every page:
11px, weight 600, upper case, `letter-spacing: 0.08em`, `--muted`. Two
headings take a colour, and only for what the colour already means: the
heading of what waits on a person (*Waiting on you*) is `--signal`, and a
heading whose subject is a verdict takes that verdict's colour (*Triage ·
failed* is `--fail`). A warning such as *Watch out* is muted. A count beside a
heading is mono, normal weight.

## Cards and panels

One radius, `--radius: 3px`, for every card, panel, input and button. Pills
(`999px`) and dots (`50%`) are not boxes and keep theirs. A card or panel's
neutral border is `1px solid var(--rule)`, never a shadow; a border that says
a state (a card's state stripe, a blocked or broken box) keeps its state's
colour.

## Links

A link inside text — a sentence, a panel, a metadata line, *+ 8 more*,
*runs ↗* — is `--accent` with an underline always on (1px, offset 2px).
Navigation (the bar, the place line, view tabs, menus, ⌘K) and a link that is a
whole card or a whole row are not underlined; their shape says they are
clickable. A card's own issue number (`#1435` on a home card) is part of the
card and stays muted and plain: a second coloured link on every card would
compete with its title. A link somebody else wrote, inside a ticket body,
keeps its dotted ink underline so it does not read as the board's own. A link
that leaves the board ends with ` ↗`.

## Buttons

Two kinds, two sizes:

| | primary | secondary |
|---|---|---|
| ground | `--accent` | `--surface` |
| text | `--surface` | `--accent-ink` |
| border | `--accent` | `--rule-2`, `--accent` on hover |

Regular is 12px weight 600, padding 6px 12px; small is 11px, padding 4px 9px;
both `--radius`. A decision block — a card, a row, a panel — has at most one
primary button: the one thing it asks a person to do (*Approve*, *Accept*,
*Submit PR*). A list of waiting cards has one on each card. Teal is the action;
amber stays the recommendation's sentence the action answers.

## Page titles

The place line (`Lingtai / <project ▾> / <views>`, [the-bar.md](the-bar.md))
already says where a person is, so **a page that is a view of a project has no
title**: `/`, `/p/<project>/ticket`, `/p/<project>/backlog`, `/p/<project>/ticket/landed`, `/p/<project>/pr`, `/p/<project>/recipe`,
`/report`. A page's own facts (the recipe's hash and branch) are its first line,
10px mono `--muted`.

**A page about one object has a title**: `/p/<project>/pr/<n>`, `/p/<project>/ticket/<n>` and
its sub-pages, and each `/setup` step. A state tag first (11px mono 600,
`--radius`, coloured by state), then the title (20px sans 700), then one 10px
mono `--muted` line of facts.

**The task page is the one exception**: its state word is the reason most
people open the page (#80, #87, #89, #94), so it is not a small tag. It leads
the title line at 20px weight 700 in its state's colour, followed by the
title.

## Error pages

An error page **replaces the whole content area**; a single block of a page
that cannot be read is not an error page and is not covered here. The four
cases (an unknown project, an unknown object in a known project, a page that
threw, the log unreadable) share one layout. Every value is a variable from
*Colour*, so in dark mode the page takes the variables' dark values.

**The bar.** A not-found page (404) draws the bar as every page does. A page
that threw (500) or an unreadable log (503) draws a minimal bar: *Lingtai /
<project from the address>* as links, with no health dot and no menus, because
the error boundary is a client component and cannot render the server bar.

**The column.** Centred in the content area, at most 560px wide, 14px between
its parts, top to bottom:

1. **Icon**: a 64px round, the glyph about 30px inside it. This size is
   described here and is not a named size. A 404 draws a magnifier in `--muted`
   on `--surface-2`; a 500 or 503 draws a warning triangle in `--fail` on
   `--fail-soft`.
2. **Label line**: 11px mono, weight 600, upper case, `letter-spacing: 0.08em`.
   *not found · 404* in `--muted`; *error · 500* and *unavailable · 503* in
   `--fail`.
3. **Title**: one sentence, `--fs-2xl` 28px sans, weight 700, line-height 1.25,
   `--ink` (*No project called xxd*, *This page broke*, *Lingtai cannot read its
   log*).
4. **Explanation**: one line, 16px, `--ink-2`.
5. **Two buttons**: one secondary and one primary, never two primaries (*Buttons*).
6. **Details**: a collapsed `<details>` titled *Why, and what else you can do*,
   drawn as a panel (`--surface`, `1px solid var(--rule)`, `--radius`) in 12px
   text. It holds the longer help and, last, one 10px mono `--muted` line of
   technical facts: the address, the time, the digest or the number of tries,
   the board's commit. Never a stack trace.

| case | icon | label | secondary | primary |
|---|---|---|---|---|
| unknown project, unknown object | magnifier | *not found · 404* | *Add a repository* | **All projects** |
| a page that threw | warning triangle | *error · 500* | *Copy details* | **Reload** |
| the log unreadable | warning triangle | *unavailable · 503* | *Copy lingtai doctor* | **Try again** |

So a 503 gets the warning triangle in `--fail` on `--fail-soft`, and its label
in `--fail`. Amber is never used on an error page: amber is *a person is waited
on*, and an error page waits on nobody.

## The task page's blocks

**Under the title and its facts line, every block of a task page is a panel**,
in every state ([ticket-page-b.html](ticket-page-b.html)). A panel has a
`--surface` ground, the border and `--radius` of *Cards and panels*, the full
width of its column, and 12px between it and the next. Its inner dividers are
`1px solid var(--surface-2)`; a row that closes it, such as *The whole ticket
↓* or an attempt's record, is divided from it by `1px solid var(--rule)`.

**The page spans the window, as every other page does** (2026-12-18):
no `max-width`, no centring, and no canvas grid in any state — the waiting and
resolved pages lose theirs. Its edges are the *Gutter*'s. Under the title and
its facts line is **one** `1px solid var(--rule)` rule across the content's
width; it is the only rule that crosses the page.

![A landed ticket's page across the window](ticket-page-wide-landed.png)

![A ticket waiting on you, across the window](ticket-page-wide-waiting.png)

**The page is two columns** (ADR 0118 §2): `minmax(0, 1fr)` on the left and
360px on the right, 16px apart, the right column sticky at the top of the
viewport. Below 1000px they stack, left above right. The left holds the
state's panel and then the attempt; the right holds the ticket, the ticket so
far, where it is and Discussion.

**One frame, one rule.** A panel is never drawn inside another panel: the
ticket's *Problem*, *Want* and *Watch out*, *Where it is*'s facts and
Discussion's thread sit in their panel's own frame, not in a second box
inside it. A panel's first block carries no top rule, since the frame is
already there, and a rule never follows another with nothing between them —
the attempt's header rule is not followed by a second one over its first row,
and *Your decision* has no rule over it, since its cards are framed. No block
carries a full-height accent stripe down the page's left edge.

The **stepper** is a panel's top edge with no bottom border, joined to the
attempt's panel under it: `←` and `→` as small bordered buttons, *Attempt N*
in 14px/700 with *of M* in `--fs-2xs` mono `--muted`, the attempt's state in
its state colour, then its cost and time in mono `--muted`; at the right, one
26×22px chip per attempt with its number in mono, bordered in its outcome's
colour, the chosen one filled; the *Use cases* chip before them is as wide as its label, on one line, and as tall. A step row in the attempt is 12px: the step's
name in 600 mono in its verdict's colour, one line of what it says, and its
actions as `--fs-2xs` mono chips at the right, a refusing action's chip
outlined in `--fail`. The record row closes the attempt's panel: its label a
section heading, each entry a 600 name with a `--fs-2xs` mono fact.

In the right column the figures of *The ticket so far* are a two-column
list, names `--muted`, figures mono. The ticket panel stacks *Problem*, *Want*
and *Watch out*, each a section heading over body text. *Where it is*, on a team
project's ticket, has its state word as a state tag in the heading and its
facts under it, the branch sketch one click away. Discussion's own messages
are on `--accent-soft`, right-aligned; the agent's are under a 2px
`--rule-2` left rule with its name in `--fs-2xs` mono.

A block that has nothing to say is not drawn. An empty panel is never drawn.

## A step's screenshot

Agreed on a mock on 2026-12-29 and not built yet. What an ability gives to draw
is [0134](../decisions/0134-cases-are-built-from-a-list-of-abilities.md) §2.

**Open large**, over the dark cover, from top to bottom:

- One line: a pill, *passed* on `--pass` or *failed* on `--fail`, then the result as
  one sentence in `--fs-lg` (*The heading starts 6 px to the right of the logo.*). At
  its right, a *Hide marks* button.
- The screenshot with its marks. The file is never changed; the marks are a layer.
- The step's sentence and its line number, `--fs-sm`.

**The marks** are `--fail` on a failed step and `--pass` on a passed one. A passed step
has them too, so that a person sees what was checked. Each has a 2px white edge, since
the page under it may be any colour.

| What was checked | Marks |
|---|---|
| layout | a 2px box round each element, a dashed line along each edge compared, a label with the difference |
| layout, equal space | a box round the element, and each side's distance |
| a value, a state, a style | a box, and a label beside it with what was expected and what was read |
| a count, an order | a box round each, numbered as they stand on the page |
| an action | a box round what was clicked or typed into, labelled |
| an element not found | none, and no *Hide marks*; the sentence at the top says what was not found |

- A difference under 8 px also gets a small enlarged view of the two edges beside it,
  because two dashed lines that close look like one.
- A label never covers the element it is about.

**The thumbnail** is the part of the screenshot round the marks, not the whole window
made small. It carries the boxes and no labels. Its caption is the result's sentence. An
element that was not found has the top left of the window.

## The bar's icons

The right rail carries icons without words, each with its sentence as tooltip
and accessible name: the sandbox's shield (#1183), the project's mode, and
health's dot, in that order. The mode is a 16px glyph in `--muted` — a mode is
not a state and has no good or bad: *team* is a branch leaving a line, *solo*
is one line. With all projects chosen the bar shows no mode; each row of the
project menu carries its own, after its shield.

## Gutter

Content under the bar starts 16px from each edge, in line with the bar's own
padding (#1445).

## Checking a change

A UI ticket is checked on the production build at 1440 px, in light and dark
mode, against this page. Where a rule can be held by a test that reads
`globals.css` (no colour literal, no literal font size, no radius but the
variable), the ticket that makes it true adds the test.
