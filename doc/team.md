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

![You submit; Lingtai pushes the PR branch and opens a draft PR; GitHub's CI runs the checks, and when they fail you rerun the job on GitHub and choose Check again; once they pass Lingtai adds the summary and marks it ready; a reviewer who wants a change tells you, you open a pr-fix issue on GitHub, Lingtai takes it, and an agent pushes the fix as a new commit; the reviewer merges it; Lingtai closes the tickets and merges main into your branch.](img/pr-flow.svg)

## CI waits

The conductor pushes the PR's branch and opens a draft pull request on GitHub.
If your fork has a workflow that runs on `pull_request`, the PR waits for every
check on its head; if it has none, the PR page says there is no CI step. Nothing
in the recipe is needed for that: `pr.ci.required` only narrows which checks
count. When the checks pass, the PR is topped up with its summary and marked
ready, on the head they passed. Run `lingtai pr` to follow it.

## Check again

A check that failed for a reason outside the change, a flaky test or a runner
that timed out, does not need a new ticket. Lingtai never reruns a workflow, so
rerun the failed job on GitHub first. Then choose *Check again* on the PR's page
on the board, or run the same thing from a terminal:

```sh
lingtai pr retry
```

It resumes watching the checks on the same head, and nothing is pushed. Without
the rerun it reads the same failed result and waits again.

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
