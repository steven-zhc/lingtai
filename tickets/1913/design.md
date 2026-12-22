# #1913 — design note

## Which checkout the page continues

There are four tutorial ways, and each names its project differently:

- `locallibrary-solo` (`doc/tutorial/local-solo.md:63`)
- `locallibrary-local` (`doc/tutorial/local-team.md:43`)
- the fork, through `lingtai init --github …/$repo` (`github-team.md:98`, `github-solo.md:125`)

They also land in different places: `main` for Solo, `lingtai-base` for Local + Team, and a PR branch for GitHub + Team.

**Write the page for Local + Team: `locallibrary-local`, landing on `lingtai-base`.** It is the only way whose model matches this page's own:

- `--local` in the options command.
- A landing on `lingtai-base` that the reader merges (`tutorial-more.md:74-78`).
- `lingtai ticket new --project …` with no GitHub.

The intro says this once, in one sentence that replaces `:8`: *the examples use the `locallibrary-local` checkout from [Local + Team](tutorial/local-team.md), and only that way follows the page as written*, and it names the differences: Local + Solo lands on `main`, not `lingtai-base`, and the GitHub ways reject `lingtai ticket new` with `tickets-on-github` (`apps/cli/src/ticket.ts:222`). A new project name does not make the other ways work. That sentence also covers the reader who skipped the tutorial (ticket *Edges*). The refusal section also states the hook build it needs, 2026-12-20 or later. No tutorial way links here: it is a page off the path under 0112 §19 (`doc/decisions/0112-the-site-projects-the-repository.md:140-144`), and `docs.test.ts:433` forbids the link. So don't add one.

## Express and Django: a block only where a command differs

Use the existing `<!-- site: project -->` … `**Express**` … `**Django**` … `<!-- /site: project -->` block, documented at `apps/site/src/app/docs/document.tsx:242-247`. Model it on `local-team.md:38-53`, which is the source for the commands:

- **Express:** `lingtai init --local locallibrary-local`, with no `--install` (detected).
- **Django:** the same, plus `--install 'python3 -m venv .venv && .venv/bin/pip install -r requirements.txt && .venv/bin/python manage.py collectstatic --noinput'`.
- **Build:** `npm test` (Express) or `.venv/bin/python manage.py test` (Django).

**The trap is the word caps.** `proseOf` drops code fences and HTML comments and nothing else (`apps/site/unit/docs.test.ts:125-130`). A prose sentence inside a project block therefore counts twice toward the hold's 400 words and the refusal's 350 (`:461-462`). So:

- Inside a block, put only code fences, never sentences.
- The options table stays one table outside any block. Its `--install` and `--build` rows name both forks' commands in one cell; that section has no cap.
- The hold and the refusal sections get no block at all, because the failing ticket is the same on both forks.

## The refusal section

**The ticket goes in a quoted heredoc**, as `local-team.md:79-82` does:

```
lingtai ticket new --project locallibrary-local --label feature \
  --title "…" --body - <<'EOF'
…
EOF
```

There are two reasons:

1. The fixed body contains backticks and double quotes (`` `/catalog/authors` ``, `"Author List (3)"`). The current `--body "…"` form (`tutorial-more.md:101`) would break on them.
2. Inside a fence, the roughly 130-word body does not count toward the 350.

**Copy the title and body from #1913's *The ticket* exactly**, with no edits and no reflow beyond what the heredoc needs.

**Drop the build-refusal story** at `:104-106`: "the first build is refused", "the failed `build` row", "`round 1` and `implement` running again". In the run that was actually tried, `build` passes. The refusal is visible only in the run log, while the attempt is at `implement`: a `run … exit 1` line, then the agent naming the wrong number, then `run … exit 0`.

The hold from the previous section is what makes that readable. The attempt stops at `proposed` with its log still there, and a landed run's log is deleted (CLAUDE.md, *the file is kept only while something is still owed an explanation*). Keep the instruction to read the log before pressing Approve.

What would settle whether the log survives the hold: `~/.lingtai/runs/locallibrary-local/<runId>.log` still exists while the card is under **Waiting on you**. If the operator's screenshot shows the log at the hold, that is the evidence.

## The task page as it is now

The ticket cites `acceptance-zh.md:578-590`. Those lines are the judge recipe, not the task page. The task page is `doc/milestone/0.17.0/acceptance-zh.md:620-625`:

- **Two columns:** the attempt on the left; the ticket, figures, where it is and Discussion on the right.
- **No *Ticket* or *Sandbox* tabs.**
- **A stepper**, `← Attempt N of M →`, with one dot per attempt coloured by its outcome.
- **In an attempt:** one row per step, its actions as pills, and a record row last.

The run log is no longer "inside the attempt row". While the run is going, it is the followed log on the page: `run-log.tsx:8-10`, *"the same log is rank 2 of the task page"*, rendered in `standing.tsx:1534` (`FollowedLog`) and `:1704` (`RawRunLog where="ended"`).

Replace the *History* / *Attempts* / *Run log* list at `:106-108` with these facts, checked against a running board if one is available. Keep `lingtai attach <runId>` as the terminal alternative.

## The three diagrams

`doc/img/concepts.svg` is the model to follow: nine numbered steps, `proposed` drawn apart and unnumbered (its `<title>`). ADR 0103 §1 requires this: *"A person is shown the nine numbered 1–9 and the router with no number, drawn apart from the line"* (`doc/decisions/0103-a-pass-is-ten-fixed-steps.md:33-35`). Despite the file name, the ADR says nine, so nothing here supersedes it.

**`recipe.svg`**
- Today it numbers ten rows, `01`…`10`, with `08 proposed`.
- Renumber the nine steps 1–9 and draw `proposed` beside the line, unnumbered, holding `human: Land this?`.
- Change the path to `~/.lingtai/locallibrary-local/recipe.yml`.
- An SVG has no tabs, so draw the Express values (`npm test`), and give `<desc>` and the alt text at `:43` the clause *"Express's; Django's differs at `prepared` and `build`"*.
- Change `<title>`'s "ten steps".
- Keep the `[Open the diagram at full size](img/recipe.svg)` link that `docs.test.ts:470-474` pins.

**`pass.svg`**
- Drop the `8 ·` from `proposed`, and the "Step 3:" title (no such step exists on this page).
- "writes the chapter" becomes the change; "Check the site · npm run check · build" becomes the project's tests.

**`waiting.svg`**
- The CLI line becomes `lingtai approve locallibrary-local --issue N`.
- "chapter and checks" becomes the change and checks.
- Drop the "Step 4:" title.

All three are hand-written SVG; `scripts/` holds no generator for them. Each must pass `grep -ci chapter` = 0.

## Pin it

In `docs.test.ts`'s *keeps the options, the hold and the refusal on the second page* (`:449`), add:

- `not.toContain('Chapter Garden')`
- `not.toContain('chapter-garden')`
- `toContain('nine steps')`
- for each of the three SVGs, `not.toMatch(/chapter/i)`

The `github-team.md` test at `:432-434` already does the first two. None of these lines is tied to wording that an unrelated change would move.
