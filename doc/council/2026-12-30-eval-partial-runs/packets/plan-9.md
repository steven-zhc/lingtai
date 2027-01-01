raw: Council evals: draft 9, each run says whether things got better or worse

Copy `tickets/draft-8/` to `tickets/draft-9/` and change only the copy. Draft 8 is draft 7 with one race closed in E2b (see its `changes.md`).

The owner asks that every run ends with a comparison: after some rounds of changing a prompt, is it better or worse? Draft 8 left that as later work.
Data and display stay separate: the comparison is counted from the result files and never stored.

**New ticket E9**, `feature`, blocked by E3: *each run says what got better and what got worse since the one before*.
1. After a paid run, part or full, the screen says: the run it is compared with and both prompt hashes; one word, *better*, *worse*, *mixed*, *same* or *cannot compare*;
   the cases newly wrong (with failed items), newly right and still wrong; for each item the count before and now; cost and time before and now.
2. *worse*: at least one comparable case newly wrong and none newly right; *better* the reverse; *mixed* both; *same* neither. Cost, time and how many of the three runs were right never decide the word; they are shown.
3. Only the same case is compared: same step, expected result, labels, held-out mark and page. The page needs a field: E3 adds `page`, a hash of the page's file, beside `request` and `case`. Say how many cases were left out and why.
   Another `grader`: *cannot compare*. Another model: compared, and said first.
4. The default earlier run: the newest finished one of that ability, part or full, that has a comparable case. `--against <run>` names another, such as the one from before a set of changes. Decide how results in the repository and in `LINGTAI_HOME` are both found, and what a full run may be compared with.
5. `pnpm evals --history <ability>`: one line for each earlier run, newest last: time, part or full, prompt hash, model, right of total, the word against the line before. Free, writes nothing.
6. A held-out case: name and failed items only, as everywhere.
7. Say in the ticket that one case changing is weak evidence: three runs of a few cases can differ by chance.

A comparison never changes a verdict or an exit code. No Markdown, no HTML. If the command is better shaped another way, say why. `plan.md`: eleven tickets, the edge, the later-work line. #1942's edit: how to read the comparison.
Also `doc-grading-guide.md`: its *future work* line about the view, only where no longer true.

End with `tickets/draft-9/changes.md`. Report the path and open points.
