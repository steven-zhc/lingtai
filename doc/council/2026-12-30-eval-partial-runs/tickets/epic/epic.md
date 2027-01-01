Title: epic: a prompt and its model are measured by an eval, and layout is the first ability measured
Labels: epic, feature, lingtai:hold
Sub-issues: #2010, #2011, #2012, #2013, #2014, #2015, #2016, #2017, #1942, and the large-page ticket when it is written

---

| | |
|---|---|
| **Problem** | Nobody can say whether a change to a prompt or a model made Lingtai better or worse. The one eval there is, `layout`, is written into its runner, compares with nothing and advises nothing. |
| **Want** | `evals/` is a place where any prompt of Lingtai's can be measured: free checks, a run of a part, a full run, a comparison with the version in use, advice, and one command that adopts. `layout` is the first one in it, with a version in use that was measured. |
| **Fix** | The tickets below, in order. Decided in ADR 0133, and in ADR 0134 §2 and §7. |
| **Watch out** | This is a container: work the tickets, never this one. **No ticket has an agent start a paid run**; those are the owner's, after a merge. |

---

**The infrastructure**, which every later eval uses: #2011 the package and one form for an eval and its grader; #2013 a paid run of a part, with one report; #2014 a full run; #2015 the comparison; #2016 the advice; #2017 adopting; #1942 the two guides.

**Layout**, the first ability on it: #2010 a failed measurement is never graded; #2012 held-out cases that ask something of their own; and harder cases on large pages, to be written. Today's 20 cases are all right, so a better prompt could not show.

They are one chain of *blocked by*: #2010, #2011, #2012, #2013, #2014, #2015, #2016, #2017, #1942. The large pages come after #2017.

## Out of scope

- Acceptance with use cases, and the other abilities and actions it needs (ADR 0134): the seed's params (#1940), click and fill, values, counts, styles (#1642), the judge at `acceptance-red` (#1938). They come next, on what this builds.
- Turning `layout` on in the list of abilities: a person's, with the above.
- The cold reviewer (#1941), which needs a run of another kind.

## Done when

- [ ] Every sub-issue is closed.
- [ ] The owner has run `pnpm evals layout --full` and adopted it, and `evals/layout/live.json` is on `main`.
