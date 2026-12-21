# Team mode

*Team mode — the second day on your fork: more tickets, CI, a review that sends work back*

Chapter 1 left one ticket landed on your fork and merged by your own PR. This
chapter is the second day on that same fork, in the same home: two more
tickets, the Next PR, what a PR waits on, and what to do when a review asks for
a change.

## Why team

<!-- site: callout -->
Your tickets land on your own branch, `<you>/<machine>`, and `main` moves only
through a PR you chose to submit, so **one bad ticket is one `git revert` in the
PR rather than a hole in `main`**.

![Each ticket's attempt is a branch agent/<n> cut from your branch <you>/<machine> and merged back with nobody asked; lingtai pr submit freezes your branch as <you>/<machine>-pr-<sha7>; a person merging that PR is the only way main moves, and main is then merged back into your branch once.](img/team-flow.svg)

[Open the diagram at full size](img/team-flow.svg).

## The Next PR

Every ticket that lands on `<you>/<machine>` goes into the next PR. Open two
more issues as in chapter 1, for two different stories so the changes do not
touch the same file, and once both are **Landed**:

```sh
lingtai pr
```

```text
Next PR: 2 ticket(s) landed on <you>/<machine>
```

The draft is the project's next PR, not yet submitted. It holds everything
landed on your branch since the last PR was frozen. Submit it as in chapter 1,
with `lingtai pr submit`; a submit with nothing landed is refused, and a
refused submit returns the PR to the draft.

From the submit on, four parties take turns; the sections below go through each turn.

![You submit; Lingtai opens a draft PR; CI runs; when it fails Lingtai reruns once, then opens up to two pr-fixes, then waits for you; once green the PR is ready; a reviewer asks for a change through a pr-fix issue; the reviewer merges it.](img/pr-flow.svg)

## When CI is red

The conductor pushes the PR's branch and opens a draft pull request. If your
fork has a workflow that runs on `pull_request`, the PR waits for every check on
its head; if it has none, the PR page says there is no CI step. `pr.ci.required`
only narrows which checks count. When they pass, the PR gets its summary and is
marked ready. Run `lingtai pr` to follow it.

When a check fails, Lingtai re-runs the failed jobs once. If
that goes green, the failure was flaky and the PR goes on. If it is still red,
Lingtai reads why and opens a `lingtai:pr-fix` ticket with the failure in its
body, and an agent pushes the fix. It does this at most twice a PR; after that the PR
waits for you. If it cannot read why (a log that timed out), it opens nothing and waits
for you. Under the GitHub App,
re-running and reading logs needs the `Actions: write` permission.

*Check again* only reads the checks on the same head again: it re-runs no job,
reads no log twice and does not lift the limit of two. Use it when a pr-fix
failed to open, or after you re-run a failed job on GitHub yourself because you
judge the failure flaky. Choose it on the PR's page, or from a terminal:

```sh
lingtai pr retry
```

If Lingtai stopped after two pr-fixes or could not read the failure, and the
failure is real, open a pr-fix from the PR's page instead.

## A review asks for a change

Review the PR on GitHub as you would anyone's. Lingtai does not read review
comments, so a comment alone starts nothing. To send the change back, open the
PR's page on the board and choose *New pr-fix ticket*: it opens GitHub's
new-issue form with the `lingtai:pr-fix` label, which `init` already created on
your fork, and a title put in. Write what must change, assign the issue to
yourself, and create it. That ticket is cut from the PR's branch and lands on
it, so the fix is another commit on the same PR. The PR stays ready and does
not go back to a draft, and CI runs again on the new head.

## Back to the draft

If the PR is the wrong one, rather than one needing a fix, send it back:

```sh
lingtai pr back
```

It closes the draft pull request on GitHub, and its tickets join the draft
again, to be submitted later with whatever lands next. It is refused while a
step runs.

## Merge

Merge the PR on GitHub as your repository allows. Lingtai marks it Merged when
GitHub reports it merged, then closes the PR's tickets and catches your branch
up with `main`.

## Next

[Writing a ticket](tickets.md): how to turn a task into tickets an agent can
land. The same day on a checkout without GitHub is in
[Without GitHub](tutorial/local-team.md).
