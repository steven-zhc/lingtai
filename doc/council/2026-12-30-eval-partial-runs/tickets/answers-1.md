raw: Answers to the plan's questions, from the Chair, 2026-12-31

Each follows from the approved design or from what the code does today, but the first, which is the Chair's proposal and goes to the
owner with the plan. Revise the files in place, remove every `[NEEDS CLARIFICATION]`, and keep each body as short as it can be.

1. **Large pages.** Add one small ticket, E8: a developer's script in the repository that starts the board on an empty store, fills it from
   `e2e/seeds/`, and saves pages with their styles inside and scripts and outside links removed, rows repeated with made-up names, to
   `evals/pages/`. The agent writes it and does not run it. The operator runs it once and commits what it saves: four pages of over 300
   snapshot lines, two for act and two for layout, so that no held-out page is also an ordinary one. The script prints each page's
   count of snapshot lines, and refuses a page that holds an outside link. Blocked by nothing. E5 and E7 are blocked by E8 and say that they also
   need the operator's commit of the pages, which no GitHub edge shows. In `plan.md` mark this as the owner's to confirm, with the other choice: the
   agent writes the pages by hand from the board's components, as `bar-middle` was, which needs no run but is less like the real page.
2. **The right choice, and `Page.act` fails**: a fault, so the run is *incomplete*, and in `--dry` the ability is *broken*. The model did its part.
3. **The value** is compared only where it is used: a fill's text or option, a key, a scroll's direction. Never for click or hover.
4. **`act/select` or `act/fill`**: both expect the action `fill`. `--dry` checks that the labelled element is a native `<select>` for `select`
   and is not for `fill`. For an element that is not on the page, `case.json` says which control was meant, and the folder must agree with it.
5. **One case** is named `layout/align/off-left-2px`. `--dry` may take names of several abilities; a paid run may not.
6. **Ctrl+C** writes no summary, as #1996 decided; the answers already saved stay. The same for a crash. Say so in E2 as an edge.
7. **Finished** includes a run that stopped early because ordinary cases failed: it ends `fails`. An *incomplete* run is not finished, so an older pass
   still decides, and `--dry` and `--list` also say that a later run did not finish. Where the newest finished run failed, `--dry` says that it failed, and
   never `no new run needed`.
8. **`measured()`, `passed` and the summary's `measured` line** stay as they are. A person records `passed` as today. Out of scope in E3.
9. **`--dry` exits 0** when every label is right, whether or not a new run is needed.
10. **A model call that fails or times out** is *no answer*, as today.
11. **Production's failed read** is unchanged. Yes, that is meant.
12. **Which evals.** Scenarios, held-out cases and `--full` apply to what is on the list of abilities and actions (ADR 0134 §2): layout, act, seed
    params (#1940), style (#1642). They do not decide the judge (#1938) or the reviewer (#1941). So cut `edit-1938.md` to: blocked by E2, and one line in its
    body saying that E2 changed the runner's commands and that the body is read again before its hold is lifted. Edges to propose: #1940 is blocked by E2 and no longer by
    #1938, since the design puts the seed's params before the judge; #1942 is blocked by E3 only, because #1642 is parked and would hold it, and each later eval adds its own row.
    `case-writing` in ADR 0133 §5 stays where it is.
13. **`<select multiple>`**: refused by name. The design covers a drop-down that holds one choice.

Also: "16 of the 20 pages give the model 4 lines or fewer" was counted in this council by a free dry pass, not by the operator; say *a dry pass on
2026-12-31 counted*. The design is approved (`approvals.md`, 2026-12-31 05:28 UTC); its header is from before that. Do not cite council files in ticket bodies.

Rewrite the same files in your worktree, add `E8.md`, and report with the new sha256 of each.
