# GitHub + Team

*Tutorial — fork a site, land a ticket, and offer it upstream*

We use [Chapter Garden](https://github.com/steven-zhc/chapter-garden), a small
fiction site: you fork it and open a ticket, Lingtai does it, you merge the PR,
and you can offer it upstream. At the end, the chapter an agent wrote
for you is on [cg.hczhang.com](https://cg.hczhang.com/en/).

![Fork, open a ticket, Lingtai takes it, it lands, PR, merged upstream.](../img/tutorial-flow.svg)

**What it costs.** About ten minutes of your own time. A ticket like this one
usually costs $1 to $2 and takes the agents a few minutes. On a Claude or
ChatGPT subscription it comes out of your plan's usage limits; only an API key
is billed for it.

## Before you start

**Lingtai needs:** Lingtai [installed](../install.md), and Claude Code or Codex
signed in.

**This chapter also needs:** the GitHub CLI (`gh`), signed in with the line
below, and Node.js 26.13.0 for Chapter Garden's own build. Both are in
[the install page's appendix](../install.md#appendix-tools-the-chapters-use).
You need `gh` even if you do the GitHub steps on the website: Lingtai reaches
GitHub through its sign-in.

```sh
gh auth login --hostname github.com --scopes repo,workflow
```

This is the GitHub + Team way. For another, go back to the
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

![The fork's page: forked from steven-zhc/chapter-garden, with an Issues tab.](../img/tutorial-web-forked.png "screenshot")

## Step 2 — Set up this machine

```sh
lingtai init --github "$(gh api user -q .login)/chapter-garden"
```

`init` sets up this machine, then adds your fork as a project with the labels
Lingtai reads. Three of its questions need a look here; press Enter at every
other one to take its default:

| Question | Answer |
|---|---|
| `the most one day may spend, in dollars …` | Type `10`. Lingtai stops for the day once that is spent |
| `use this setup?` | Press Enter. It uses the agents signed in here; with two, one implements and the other reviews |
| `<login>/<machine> does not exist. Make it from origin/main and push it?` | Press Enter (yes). That is your own branch, where tickets land |

**You got it right when** `init` ends on `✓ ready`. What you answered is kept in
the project's [recipe](../recipe.md), and you can change it later.

![The terminal after init: chapter-garden added, the agents it found, then ready.](../img/tutorial-init-done.png "screenshot")

When `init` offers to set up the Claude Code token, answer yes and finish the
sign-in in the browser. That is the token the sandboxed agent uses; skip it and
the first ticket fails until you run `lingtai token claude`.

![The browser page where Claude asks you to authorize the sign-in.](../img/tutorial-init-claude-login.png "screenshot")

## Step 3 — Open one issue

We open one ticket that asks for a new chapter of a story. Its `feature` label
was made on your fork in step 2. Create it once; a second issue is a second paid
ticket.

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

3. In the right column, set **Assignees** to yourself and **Labels** to
   `feature`, then click **Create**.

   ![The form filled in, assigned to you, labelled feature.](../img/tutorial-web-issue-form.png "screenshot")

**You got it right when** the issue is open on **your** fork, with the
`feature` label and you as assignee.

![The issue open on the fork, assigned to you, labelled feature.](../img/tutorial-web-issue-created.png "screenshot")

## Step 4 — Start

```sh
lingtai start
```

This starts the conductor, which takes tickets and runs the agents. Leave it
running. In a second terminal, open the board:

```sh
lingtai board
```

**What happens:** the card starts in **Queued** and moves to **Running** when
Lingtai takes it: the implement agent writes the chapter and the review agent
reads it again. If the review raises a problem, it goes back for a fix, and the
card stays in **Running** meanwhile. A few minutes later the card is
**Landed**:

![The card in Landed, on your branch, numbered 1 to 3.](../img/tutorial-board.png)

1. **Landed**: merged into your branch.
2. **on your branch**: not on `main` yet.
3. **1 not in a PR yet**: waiting for your PR.

If the card stops in **Waiting on you**, Lingtai needs a decision. Open the
card: it says why, and what you can choose.

## Step 5 — Submit and merge your PR

This project is in team mode, the one `init` suggests: each ticket lands on your
own branch, and `main` moves only when you merge a PR. See what the next one
holds:

```sh
lingtai pr
```

```text
Next PR: 1 ticket(s) landed on <your login>/<machine>
  #1 Add the next chapter to The Sun's Ninth Minute
```

Submit it, with `lingtai start` still running:

```sh
lingtai pr submit
```

It also buys one more paid agent run, which writes the PR's title and summary.
The PR opens on your fork. Read it on GitHub and merge it there; the issue
closes with it.

**That is it.** One ticket, implemented and reviewed by agents, merged by you.
Step 6 is optional.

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
  `lingtai token claude`, then see [When something fails](../when-it-fails.md) to
  send the ticket round again.
- **The card stays in Queued:** check that the issue is on your fork, has the
  `feature` label, and is assigned to you.

Anything else: [When something fails](../when-it-fails.md).

## Next

Next: [Concepts](../concepts.md), what a ticket does between start and landing.
[Team mode](../team.md), chapter 4, covers the rest of this workflow: more
tickets, CI, and a review that asks for a change.
