# Local + Solo

*Tutorial — a checkout on your machine, a ticket made by hand, and it lands on main by itself*

Choose this when the repository is only on this machine and nobody else works
in it. A ticket is made with `lingtai ticket new`, and once its review passes it
lands on `main` with nobody approving it, and the ticket is closed. There is no
PR and no branch to merge.

We use [Chapter Garden](https://github.com/steven-zhc/chapter-garden), a small
fiction site: you clone it, ask for a new chapter of one of its stories, and an
agent writes it, another reviews it, and it lands on `main`.

**What it costs.** About ten minutes of your own time. A ticket like this one
usually costs $1 to $2 and takes the agents a few minutes. On a Claude or
ChatGPT subscription that comes out of your plan's usage limits rather than
costing extra; only an API key is billed for it.

## Before you start

**Lingtai needs:** Lingtai [installed](../install.md), and Claude Code or Codex
signed in.

**This way also needs:** Node.js 26.13.0, to read the chapter on the site
([the install page's appendix](../install.md#appendix-tools-the-chapters-use)).
No GitHub account: the clone below is anonymous.

This is the Local + Solo way. For another, go back to the
[tutorial](index.md) and pick yours.

## Step 1 — Clone and set up

```sh
git clone https://github.com/steven-zhc/chapter-garden.git chapter-garden-solo
lingtai init --local chapter-garden-solo
```

A project is named by its directory, so this one is `chapter-garden-solo`.
`init` sets up this machine, then adds the project. Four of its questions need
an answer of their own; press Enter at every other one to take its default:

| Question | Answer |
|---|---|
| `the most one day may spend, in dollars …` | Type `10`. Lingtai stops for the day once that is spent |
| `Does anyone else work on this repository?` | Press Down to *Solo — just me: each ticket lands on main by itself*, then Enter |
| `the branch this project's recipe governs and merges into` | Type `main`. The default, `lingtai-base`, would land every ticket on a branch beside `main` instead |
| `each change lands on main without anyone approving it — add this project anyway?` | Press Enter (yes) |

When `init` offers to set up the Claude Code token, answer yes and finish the
sign-in in the browser.

**You got it right when** `init` ends on `✓ ready`.

## Step 2 — Move the checkout off main

Lingtai lands each ticket by updating `main` in this checkout, and git refuses
to update a branch that is checked out. So leave `main` before the first
landing:

```sh
git -C chapter-garden-solo switch --detach
```

The files stay as they are. You only switch back to read what landed, and then
off again.

## Step 3 — Make a ticket

Run once; a second run is a second paid ticket.

```sh
lingtai ticket new --project chapter-garden-solo --title "Add the next chapter to The Sun's Ninth Minute" --label feature \
  --body "Find the latest chapter of this story and write one new chapter that continues it. Follow the story's existing language, chapter numbering, and Markdown layout. Keep earlier chapters unchanged. Done when the new chapter appears on the site."
```

**You got it right when** Lingtai prints `created #1`.

## Step 4 — Start

```sh
lingtai start
```

Leave it running. In a second terminal, run `lingtai board`; the board opens in
your browser. The card moves from **Queued** to **Running**, and a few minutes
later to **Landed**, this time on `main`. The terminal running `lingtai start`
says so:

```text
#1  Add the next chapter to The Sun's Ninth Minute — admit ✓ … review ✓ proposed ✓ merge ✓ end ✓ · … · landed in 1eb91cf
```

Look at what landed, and see that the ticket is closed:

```sh
git -C chapter-garden-solo log --oneline -3 main
lingtai ticket list --project chapter-garden-solo
```

The log's top line is a merge of `agent/1`, and the list says
`no open tickets for chapter-garden-solo`. To read the chapter on the site, run it in the same
checkout, still off `main` (`--detach`), as step 2 explained:

```sh
cd chapter-garden-solo
git switch --detach main
npm ci
npm run dev
```

Open `http://localhost:4321/en/` and the story.

**That is it.**

## What Solo changes

- Every ticket with a kind label and no `lingtai:hold` is taken; nobody is
  assigned.
- Each ticket lands on the recipe's `branch.main`, `main` here, and is closed
  when it lands.
- There is no PR: `lingtai pr submit` is refused in a solo project.

## If you get stuck

- **The card stops in Waiting on you with `base-checked-out`:** `main` is
  checked out in `chapter-garden-solo`. Run step 2, then
  `lingtai approve chapter-garden-solo --issue 1 --note "moved off main"`; the
  landing goes ahead.
- **The ticket landed on `lingtai-base`:** you pressed Enter at the branch
  question. Change `branch.main` to `main` in
  `~/.lingtai/chapter-garden-solo/recipe.yml`; the next ticket lands there.
- **The first ticket fails at once for a missing token:** run
  `lingtai token claude`, then see [When something fails](../when-it-fails.md).

## Switching to Team later

Edit the recipe; nothing moves a project between the modes by itself.
[Upgrading to 0.16](../upgrading-to-0.16.md#4-switching-to-team-if-you-want-it)
has the YAML for going to team, and [the recipe](../recipe.md) has the keys.
Team refuses `take: all` and `take: unassigned`; solo refuses
`branch.personal`.

## Next

Next: [Concepts](../concepts.md), what a ticket does between start and
landing. [Team mode](../team.md) is for working beside other people.
