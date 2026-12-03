# Without GitHub

*Chapter 3 — a checkout on your machine, no GitHub account, no remote*

Chapters 1 and 2 ran on a fork. Lingtai also works on a plain git checkout
with no GitHub at all: tickets are made with `lingtai ticket new` instead of
issues, work lands on a branch called `lingtai-base`, and the checkout is its
own remote, so no pull request is opened anywhere. Nothing reaches `main` until
you merge it.

## What changes

Four things differ from the fork. A ticket is a `lingtai ticket new` row in
Lingtai's own log rather than a GitHub issue, so it is never assigned and no
label is created. Your personal branch is `lingtai-base`, because there is no
login to name it after. A submit freezes `lingtai-base` into a branch of its
own, `lingtai-base-pr-<sha7>`, and opens nothing. And there is no pull request on
GitHub, so no CI check waits on it and no review comment can send work back.
Everything else, the board, the agents, the review and the cost, is as before.
Choose this for a first look at a repository you cannot push to, or for work
that should stay on one machine until you decide otherwise.

## Set up

Clone Chapter Garden into a directory of its own and register the clone with
`--local`. `init` asks the same questions as in chapter 1, and you answer them
the same way.

```sh
git clone https://github.com/steven-zhc/chapter-garden.git chapter-garden-local
lingtai init --local chapter-garden-local
```

A project is named by its directory, so the new name keeps this one apart from
the fork you registered in chapters 1 and 2: with two projects in one home,
`ticket` and `pr` commands are refused until you name one. Below, the project is
`chapter-garden-local`.

## A ticket, made by hand

Pick a story from the [bookshelf](https://cg.hczhang.com/en/). Run once; a
second run is a second paid ticket.

```sh
lingtai ticket new --project chapter-garden-local --title "Add the next chapter to The Sun's Ninth Minute" --label feature \
  --body "Find the latest chapter of this story and write one new chapter that continues it. Follow the story's existing language, chapter numbering, and Markdown layout. Keep earlier chapters unchanged. Done when the new chapter appears on the site."
```

Continue when Lingtai prints `created #N`. Then `lingtai start` and, in a
second terminal, `lingtai board`, as in chapter 1. When review passes, the card
is **Landed** on `lingtai-base`, not yet on `main`. Look at what landed:

```sh
git -C chapter-garden-local log -1 --stat lingtai-base
git -C chapter-garden-local diff main...lingtai-base
```

To read it on the site, start it from a second clone, since Lingtai keeps
landing into the first:

```sh
git clone -b lingtai-base chapter-garden-local garden-preview
(cd garden-preview && npm ci && npm run dev)
```

Open `http://localhost:4321/en/` and the story you picked.

## Submit

The flow is the one chapter 2 draws, with `lingtai-base` for your branch.

```sh
lingtai pr submit chapter-garden-local
```

This needs a running conductor, so leave `lingtai start` up. It freezes
`lingtai-base` at one commit, pushes that commit to a branch of its own and
runs the build. It also buys one more paid agent run, which writes the PR's
title and summary. Run `lingtai pr chapter-garden-local` until the PR leaves `in-progress`.

```text
PR 1: in-review — lingtai-base-pr-38c5b7e
```

The branch name ends that line: copy it from `lingtai pr chapter-garden-local`, since a clash adds a
suffix. Your checkout is the remote, so the branch is pushed into it and no pull
request is opened anywhere. You review the PR as a diff:

```sh
git -C chapter-garden-local diff main...lingtai-base-pr-<sha7>
```

## Merge it

Merge the PR's branch, not `lingtai-base`, which may already hold landings that
belong to the next draft. Do it on `main`, with a merge commit:

```sh
git -C chapter-garden-local switch main
git -C chapter-garden-local merge --no-ff lingtai-base-pr-<sha7>
```

There is no `git push`, because your checkout's `main` is the remote's `main`.
Stay on `main` afterwards: Lingtai then merges `main` back into `lingtai-base`,
and a push into a branch you have checked out is refused. Never squash, for the
reason chapter 2 gives. Keep `lingtai start` running: the conductor notices the
merge on a later sweep, so run `lingtai pr chapter-garden-local` until it reports it.

```text
PR 1: merged by git at 2026-11-24T10:00:00.000Z
```

That line means the PR is Merged, not yet that its tickets are closed. Ask for
the tickets themselves:

```sh
lingtai ticket list --project chapter-garden-local
```

They are closed once none of them is listed; if one still is, run it again
after a moment.

## Next

Next: [How an attempt goes](concepts.md) — what a ticket does between start and landing.
