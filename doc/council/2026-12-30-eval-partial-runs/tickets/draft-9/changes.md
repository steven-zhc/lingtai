# Draft 9: each run says what got better and what got worse

Changed from draft 8. Nothing is published, and no auditor has read these changes.

| File | Change |
|---|---|
| `E9.md` | **New**, `feature`, blocked by E3: the comparison after a paid run, `--against`, `--history`. |
| `E3.md` | Writes a third hash, `page`, of `page.html`. Its freshness table is unchanged. *A finished one without these hashes* now names `request` and `case`. One test added. |
| `E2b.md` | E3 adds three fields, not two; the comparison is out of scope, E9's. |
| `edit-1942.md` | The README says how to read the comparison; blocked by adds E9. |
| `plan.md` | Eleven tickets, the edge E3 → E9, R27, its rows, and the later-work line. |
| `doc-grading-guide.md` (now version 5, outside the draft) | The view's future-work line: the comparison is on the screen; a page or document is still later. |

## Decisions E9 makes

- **Both places** are read; where one run name is in both, the repository's is read.
- **A full run may be compared with a part**, over the cases they share. Then one more line names the older finished full run, for `--against`, since a part leaves held-out cases out. That line was not asked for.
- **Default**: the newest finished run *older* than this one by its name, so a committed run from a machine whose clock is ahead is not taken.
- An *incomplete* run is never the default, but `--against` may name it, and an incomplete current run is compared over what it graded.
- `--against` with a run that is missing or unreadable is refused before anything is spent. Another `grader` is not refused: the run happens and says *cannot compare*.
- The comparison prints no step, `expected`, `got` or model's reason for any case, so a held-out case needs no special rule.
- A case with no page (the judge's) is compared by `case` alone.

## Open points

1. **A style-only change to a layout page** changes `page` but not `request`. E3 then says *no new run needed* while E9 leaves that case out as *page changed*. I left E3's table as it was. I would add `page` to its *run again* rows: the saved pass was for another page.
2. **Seeing a comparison again costs a run.** `--against` works on a paid run only, and `--history` prints one word a line. A free `--compare <ability> <before> [<after>]` would print the whole block from two saved files. It is the better shape if you compare after the fact; it is not in the ticket because it was not asked for.
3. **`--history`'s word can differ** from what was printed after that run: it compares with the line before, as asked, and the line before can be another part with no case in common.
4. **E9 and E5 are both unblocked by E3** and both change `run.ts`. No edge between them was added.
5. **`results-format.md` does not list `page`**, and I did not edit it.
