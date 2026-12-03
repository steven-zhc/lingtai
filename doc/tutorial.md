# Tutorial

*Tutorial — fork a site, land a ticket, and offer it upstream*

We use [Chapter Garden](https://github.com/steven-zhc/chapter-garden), a small
fiction site, to walk through one real piece of Lingtai work: you fork it, open
a ticket, Lingtai takes it and does it, the change lands, you submit and merge a
PR, and you can then offer it upstream. At the end, the chapter an agent wrote
for you is on [cg.hczhang.com](https://cg.hczhang.com/en/).

![Fork, open a ticket, Lingtai takes it, it lands, PR, merged upstream.](img/tutorial-flow.svg)

**What it costs.** About ten minutes of your own time. A ticket like this one
usually costs $1 to $2 and takes the agents a few minutes. **On a Claude or
ChatGPT subscription, that costs you nothing extra**: the figure is what the
same work would cost through the API, and it comes out of your plan's usage
limits instead. Only an API key is billed for it. Either way, step 2 sets a
daily ceiling that stops Lingtai when it is reached.

## Before you start

**Lingtai needs:** Lingtai [installed](install.md), and Claude Code or Codex
signed in.

**This chapter also needs:** the GitHub CLI (`gh`), signed in with the line
below, and Node.js 26.13.0 for Chapter Garden's own build. Both are in
[the install page's appendix](install.md#appendix-tools-the-chapters-use).

```sh
gh auth login --hostname github.com --scopes repo,workflow
```

This chapter uses GitHub. To work without it, see chapter 3,
[Without GitHub](local.md).

## Step 1 — Fork Chapter Garden

**Terminal**

```sh
# Fork Chapter Garden to your GitHub account; nothing is cloned
gh repo fork steven-zhc/chapter-garden --clone=false

# A fork starts with Issues off; turn them on. Lingtai takes its tickets from there
gh repo edit "$(gh api user -q .login)/chapter-garden" --enable-issues
```

**You got it right when** `gh repo view "$(gh api user -q .login)/chapter-garden"` shows the
repository under your own account.

**GitHub website**

1. Open [steven-zhc/chapter-garden](https://github.com/steven-zhc/chapter-garden),
   click **Fork**, then **Create fork**.
2. In your fork, open **Settings** and tick **Issues** under **Features**.

**You got it right when** your fork's page says *forked from
steven-zhc/chapter-garden* and has an **Issues** tab.

## Step 2 — Set up this machine

```sh
lingtai init
```

`init` asks its questions one at a time. Only three need an answer from you
here; press Enter at every other one to take its default:

| Question | Answer |
|---|---|
| Which project | Your fork, `<your login>/chapter-garden` |
| The most one day may spend | Type `10`. Lingtai stops for the day once that is spent |
| The agents | `init` lists the agents signed in on this machine and proposes a pair. With both signed in, it proposes one vendor to implement and the other to review: a different model catches what the first one missed |

If `init` opens a browser to sign in to Claude, finish it. That is the token
the sandboxed agent uses; skip it and the first ticket fails until you run
`lingtai token claude`.

**You got it right when** `init` ends without printing a red ✗. What you
answered is kept in the project's [recipe](recipe.md), and you can change it
later.

## Step 3 — Open one issue

Pick a story from the [bookshelf](https://cg.hczhang.com/en/), then open one
issue for it. Do it once: two issues are two tickets, and you pay for both.

**Terminal**

```sh
gh issue create -R "$(gh api user -q .login)/chapter-garden" \
  --label feature --assignee @me \
  --title "Add the next chapter to The Sun's Ninth Minute" \
  --body "Find the latest chapter of this story and write one new chapter that continues it. Follow the story's existing language, chapter numbering, and Markdown layout. Keep earlier chapters unchanged. Done when the new chapter appears on the site."
```

**You got it right when** `gh` prints an issue link on **your** fork.

**GitHub website**

1. In your fork, open **Issues → New issue**.
2. Paste the title and body from the terminal tab.
3. In the right column, set **Assignees** to yourself and **Labels** to
   `feature`, then click **Create**.

**You got it right when** the issue is open on **your** fork, with the
`feature` label and you as assignee.

## Step 4 — Start

```sh
lingtai start
```

Leave it running. In a second terminal, run `lingtai board`; the board opens in
your browser.

**What happens:** the card starts in **Queued** and moves to **Running** when
Lingtai takes it: the implement agent writes the chapter and the review agent
reads it again. If the review raises a problem, it goes back for a fix, and the
card stays in **Running** meanwhile. A few minutes later the card is
**Landed**:

![The card in Landed, on your branch, numbered 1 to 3.](img/tutorial-board.png)

1. **Landed**: merged into your branch.
2. **on your branch**: not on `main` yet.
3. **1 not in a PR yet**: waiting for your PR.

If the card stops in **Waiting on you**, Lingtai needs a decision. Open the
card: it says why, and what you can choose.

## Step 5 — Submit and merge your PR

You chose team mode at `init`: each ticket lands on your own branch, and `main`
moves only when you merge a PR. See what the next one holds:

```sh
lingtai pr
```

```text
Next PR: 1 ticket(s) landed on <your login>/chapter-garden
  #1 Add the next chapter to The Sun's Ninth Minute
```

Submit it, with `lingtai start` still running:

```sh
lingtai pr submit
```

The PR opens on your fork. Read it on GitHub and merge it there; the issue
closes with it.

**That is it.** You have taken one ticket through Lingtai: opened, implemented
and reviewed by agents, landed, read and merged by you. Step 6 is optional.

## Step 6 (optional) — Offer it upstream

The change is on your fork's `main` now. To see it on
[cg.hczhang.com](https://cg.hczhang.com/en/), open a PR to the upstream:

```sh
gh pr create --repo steven-zhc/chapter-garden --head "$(gh api user -q .login):main" \
  --title "Add the next chapter to The Sun's Ninth Minute" --body "Written with Lingtai."
```

This is an ordinary GitHub PR, and Lingtai takes no part in it. Once the
upstream merges it, your chapter is live.

## If you get stuck

- **`gh` says you are not signed in, or lack a scope:** run the
  `gh auth login` line from *Before you start* again.
- **The first ticket fails at once for a missing token:** run
  `lingtai token claude`, then see [When something fails](when-it-fails.md) to
  send the ticket round again.
- **The card stays in Queued:** check that the issue is on your fork, has the
  `feature` label, and is assigned to you.

Anything else: [When something fails](when-it-fails.md).

## Next

This chapter already used team mode. The next one, [Team mode](team.md),
covers it in detail: more tickets, CI, and what to do when a review asks for a
change.
