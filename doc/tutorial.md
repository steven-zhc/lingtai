# Tutorial

*Tutorial — fork a site, land one ticket, offer it back*

Try Lingtai on [Chapter Garden](https://github.com/steven-zhc/chapter-garden),
an Astro site, the way an open-source day goes: fork it, let an agent work an
issue on your fork, merge your own pull request, then offer the change upstream.

## Before you start

You need Git, Claude Code or Codex signed in (Copilot may join them, but cannot
review on its own), Node.js 26.13.0 with npm, and the GitHub CLI signed in with `repo` and `workflow`:

```sh
gh auth login --hostname github.com --scopes repo,workflow
```

See [requirements](requirements.md). If you use the GitHub App rather than `gh`,
read [GitHub](github.md); this chapter uses `gh`. With no GitHub account, you
cannot follow this chapter; [a project without GitHub](local.md) needs none.

## Step 1 — Fork Chapter Garden

```sh
gh repo fork steven-zhc/chapter-garden --clone
gh repo edit <you>/chapter-garden --enable-issues
```

A fork starts with Issues off, and step 3 fails without the second line. If you
already have the fork, `gh repo fork` says so and the second line is safe to run
again.

## Step 2 — Set up this machine

Install Lingtai and register your fork. `init` asks which GitHub project to
work on: pick your fork. Press Enter at the mode question to make a **team**
project; [`solo`](solo.md) is the other.

```sh
curl -fsSL https://lingtai.hczhang.com/install.sh | sh
lingtai init
```

With the sandbox on, `init` runs `claude setup-token` once, opening a browser.
Skip it and the first ticket fails until `lingtai token claude`; see
[requirements](requirements.md#tokens-for-a-sandboxed-run).

If `lingtai` is not found, add `~/.local/bin` to `PATH`.

**The one choice: the implement agent and the review agent.** `init` offers only
the agents signed in on this machine, and proposes:

| Signed in | Implement agent | Review agent |
|---|---|---|
| Claude Code only | Claude Code | Claude Code |
| Codex only | Codex | Codex |
| Both | Claude Code | Codex |
| Copilot and one other | Copilot or the other | the other |

Copilot is offered as the implement agent only: it cannot review, so setup
refuses a machine with only Copilot. Otherwise one agent is
enough: it writes the change, then reads it again cold. A review agent from
another vendor catches more of what the implement agent missed.

## Step 3 — Open one issue

Pick a story from the [bookshelf](https://cg.hczhang.com/en/). Run once; a second
run is a second paid ticket.

```sh
gh issue create -R <you>/chapter-garden --label feature --assignee @me \
  --title "Add the next chapter to The Sun's Ninth Minute" \
  --body "Find the latest chapter of this story and write one new chapter that continues it. Follow the story's existing language, chapter numbering, and Markdown layout. Keep earlier chapters unchanged. Done when the new chapter appears on the site."
```

## Step 4 — Start

Starting pays for at least two runs, implement agent and review agent, on the accounts above.
Each finding sent back to the implement agent costs one judge run, one more implement-agent run and
one more review-agent run, since the fix is reviewed again.

```sh
lingtai start
```

Leave it running; `Ctrl+C` stops after the attempt in flight. In a second
terminal run `lingtai board` to watch it.

When review finds problems, they go back to the implement agent, up to six
times, and a judge — or you — decides each time. The card stops in **Waiting on you** only when those rounds run out or
the judge cannot settle it.

When review passes, the card is **Landed**:

![The card in Landed, on your branch, numbered 1 to 3.](img/tutorial-board.png)

1. **Landed**: merged into your branch.
2. **on your branch**: not yet on `main`.
3. **1 not in a PR yet**: waits for your PR.

To OK each landing first, declare a `human:` at `proposed:`; see [the recipe](recipe.md).

## Step 5 — Submit and merge your PR

`lingtai pr` shows what the next PR holds:

```text
Next PR: 1 ticket(s) landed on <you>/chapter-garden
  #1 Recommend Lingtai: add recommend/lingtai-20261201.md
```

Submit it:

```sh
lingtai pr submit
```

```text
✓ chapter-garden submitted — the PR being submitted — in progress, <you>/chapter-garden-pr-22f0f60 frozen at 22f0f60
```

The pull request opens on your fork, ready for review. Read it on GitHub and
merge it there; the issue closes. A change you ask for in review is a
`lingtai:pr-fix` issue, covered in [Team mode](team.md).

## Step 6 — Offer it upstream

Read Chapter Garden's
[`CONTRIBUTING.md`](https://github.com/steven-zhc/chapter-garden/blob/main/CONTRIBUTING.md),
then open the pull request yourself:

```sh
gh pr create --repo steven-zhc/chapter-garden --head <you>:main --fill
```

This is an ordinary GitHub pull request. Lingtai does not open it and does not
watch it. Your `main` carries the change plus two merge commits, `Merge branch
'agent/N' into HEAD` and `Merge pull request #N …`, so the maintainer may squash it.

## Next

Next: [Team mode](team.md) — the way we recommend working.
