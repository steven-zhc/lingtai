# Team mode

*Team mode — the second day on your fork: more tickets, CI, a review that sends work back*

Chapter 1 left one ticket landed on your fork and merged by your own PR. This
chapter is the second day on that same fork, in the same home: two more
tickets, the Next PR, what a PR waits on, and what to do when a review asks for
a change.

## Why team

Your tickets land on your own branch, `<you>/<machine>`, and `main` moves only
through a PR you chose to submit. Nobody has to watch each landing, and one bad
ticket is one `git revert` in the PR rather than a hole in `main`. A team
project is the default for every new project, even for one person, because the
review you would want from a colleague is the review of one PR.

![A ticket's attempt lands on your branch with nobody asked; lingtai pr submit freezes it as <you>/<machine>-pr-<sha7>, and only a person's merge commit moves main.](img/team-flow.svg)

[Open the diagram at full size](img/team-flow.svg).

## More tickets

Pick two other stories from the bookshelf, so the two changes touch different
files, and open one issue for each. Run each once: another run is another
ticket and another paid attempt, an implement agent and a review agent.

```sh
gh issue create -R <you>/chapter-garden --label feature --assignee @me \
  --title "Add the next chapter to <first story>" \
  --body "Find the latest chapter of this story and write one new chapter that continues it. Follow the story's existing language, chapter numbering, and Markdown layout. Keep earlier chapters unchanged."
```

Repeat it for the second story. Keep `lingtai start` running and watch
`lingtai board` until both cards are **Landed**. If two tickets do change the
same file, an agent resolves the conflict; chapter 7 has the details.

## The Next PR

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

Merge the PR on GitHub with a merge commit, never a squash. Lingtai marks a PR
Merged when GitHub reports it merged, so a squash-only repository still
completes; a merge commit keeps your branch's history in `main`. The
conductor then closes the PR's tickets and catches your branch up with `main`.
Each new ticket from here is one more paid attempt, and each submit one more
paid summary, so the cost follows the tickets you open.

## Next

Next: [Without GitHub](local.md) — the same day on a checkout on your machine.
