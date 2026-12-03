# GitHub + Solo

*Tutorial — fork a site, open an issue, and it lands on main by itself*

Choose this when the repository is on GitHub and nobody else works in it. Each
ticket is an issue; once its review passes, it lands on `main` with nobody
approving it, and the issue is closed. There is no pull request to submit or
merge.

We use [Chapter Garden](https://github.com/steven-zhc/chapter-garden), a small
fiction site: you fork it, open an issue asking for a new chapter of one of its
stories, and an agent writes it, another reviews it, and it lands on your
fork's `main`.

**What it costs.** About ten minutes of your own time. A ticket like this one
usually costs $1 to $2 and takes the agents a few minutes. On a Claude or
ChatGPT subscription it comes out of your plan's usage limits; only an API key
is billed for it.

## Before you start

**Lingtai needs:** Lingtai [installed](../install.md), and Claude Code or Codex
signed in.

**This way also needs:** the GitHub CLI (`gh`), signed in with the line below,
and Node.js 26.13.0 for Chapter Garden's own build. Both are in
[the install page's appendix](../install.md#appendix-tools-the-chapters-use).
You need `gh` even if you do the GitHub steps on the website: Lingtai reaches
GitHub through its sign-in.

```sh
gh auth login --hostname github.com --scopes repo,workflow
```

This is the GitHub + Solo way. For another, go back to the
[tutorial](index.md) and pick yours.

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

   ![The Fork button on steven-zhc/chapter-garden.](../img/tutorial-web-fork.png "screenshot")

   ![Create a new fork, owned by your account; then Create fork.](../img/tutorial-web-create-fork.png "screenshot")

2. In your fork, open **Settings** and tick **Issues** under **Features**.

   ![Issues ticked under Features in the fork's settings.](../img/tutorial-web-enable-issues.png "screenshot")

**You got it right when** your fork's page says *forked from
steven-zhc/chapter-garden* and has an **Issues** tab.

## Step 2 — Set up this machine

```sh
lingtai init --github "$(gh api user -q .login)/chapter-garden"
```

`init` sets up this machine, then adds your fork as a project with the labels
Lingtai reads. Three of its questions need an answer of their own; press Enter
at every other one to take its default:

| Question | Answer |
|---|---|
| `the most one day may spend, in dollars …` | Type `10`. Lingtai stops for the day once that is spent |
| `Does anyone else work on this repository?` | Press Down to *Solo — just me: each ticket lands on main by itself*, then Enter |
| `each change lands on main without anyone approving it — add this project anyway?` | Press Enter (yes) |

When `init` offers to set up the Claude Code token, answer yes and finish the
sign-in in the browser. That is the token the sandboxed agent uses; skip it and
the first ticket fails until you run `lingtai token claude`.

**You got it right when** `init` ends on `✓ ready`.

## Step 3 — Open one issue

The `feature` label was made on your fork in step 2. A solo project takes every
issue with a kind label, so there is nobody to assign. Create it once; a second
issue is a second paid ticket.

**Terminal**

```sh
gh issue create -R "$(gh api user -q .login)/chapter-garden" --label feature \
  --title "Add the next chapter to The Sun's Ninth Minute" \
  --body "Find the latest chapter of this story and write one new chapter that continues it. Follow the story's existing language, chapter numbering, and Markdown layout. Keep earlier chapters unchanged. Done when the new chapter appears on the site."
```

**You got it right when** `gh` prints an issue link on **your** fork.

**GitHub website**

1. In your fork, open **Issues → New issue**.

   ![New issue on the fork's Issues page.](../img/tutorial-web-new-issue.png "screenshot")

2. Fill in the title and the description:

   Title:

   ```text
   Add the next chapter to The Sun's Ninth Minute
   ```

   Description:

   ```text
   Find the latest chapter of this story and write one new chapter that
   continues it. Follow the story's existing language, chapter numbering,
   and Markdown layout. Keep earlier chapters unchanged. Done when the new
   chapter appears on the site.
   ```

3. In the right column, set **Labels** to `feature`, then click **Create**.

**You got it right when** the issue is open on **your** fork, with the
`feature` label.

## Step 4 — Start

```sh
lingtai start
```

Leave it running. In a second terminal, run `lingtai board`; the board opens in
your browser.

**What happens:** the card moves from **Queued** to **Running**: one agent
writes the chapter and another reviews it, and a problem the review raises goes
back for a fix. A few minutes later the card is **Landed**: Lingtai has merged
the change into your fork's `main`, pushed it, and closed the issue.

If the card stops in **Waiting on you**, Lingtai needs a decision. Open the
card: it says why, and what you can choose.

**You got it right when** your fork's latest commit on `main` is a merge of
`agent/1`, and the issue is closed.

**That is it.** Step 5 is optional.

## Step 5 (optional) — Offer it upstream

To see the chapter on [cg.hczhang.com](https://cg.hczhang.com/en/), open a pull
request to the upstream:

```sh
gh pr create --repo steven-zhc/chapter-garden --head "$(gh api user -q .login):main" \
  --title "Add the next chapter to The Sun's Ninth Minute" --body "Written with Lingtai."
```

This is an ordinary GitHub pull request, and Lingtai takes no part in it. Once
the upstream merges it, your chapter is live.

## What Solo changes

- Every issue with a kind label and no `lingtai:hold` is taken; nobody is
  assigned.
- Each ticket lands on the recipe's `branch.main`, your fork's default branch,
  and its issue is closed when it lands.
- There is no PR step: `lingtai pr submit` is refused in a solo project.

## If you get stuck

- **`gh` says you are not signed in, or lack a scope:** run the
  `gh auth login` line from *Before you start* again.
- **The first ticket fails at once for a missing token:** run
  `lingtai token claude`, then see [When something fails](../when-it-fails.md)
  to send the ticket round again.
- **The card stays in Queued:** check that the issue is on your fork and has
  the `feature` label.

## Switching to Team later

Edit the recipe; nothing moves a project between the modes by itself.
[Upgrading to 0.16](../upgrading-to-0.16.md#4-switching-to-team-if-you-want-it)
has the YAML for going to team, and [the recipe](../recipe.md) has the keys.
Team refuses `take: all` and `take: unassigned`; solo refuses
`branch.personal`.

## Next

Next: [Concepts](../concepts.md), what a ticket does between start and
landing. [Team mode](../team.md) is for working beside other people.
