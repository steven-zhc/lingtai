raw: Council evals: draft 7 after audit 4

Copy `tickets/draft-6/` to `tickets/draft-7/` and change only the copy. The audit is `tickets/audit-4.md`: all four blocking findings are accepted. Check each against the code first; where one is wrong, say so and leave the text.

1. **E2c**: `answer` and `element` as the audit says. `namedLabelled` is used unchanged, so a window case with a right A and an extra, different B stays right. *not found* is decided before any other mismatch. Test both window cases and a wrong A with a missing B.
2. **E2b**: no Markdown *result*; `prompt.md` for a part and `prompt.snapshot.md` for a full run stay, where a first prompt was sent. A failed dry pass in an accepted part or full run saves *incomplete* in that run's usual place, with zero cost, no grades and the reason; `--dry` alone writes nothing. A failed write to the repository saves *incomplete* locally. A failed prompt write is *incomplete*. The ban on home paths and session ids covers every field, `modelReason` too. A held-out case's values never reach the screen, through progress lines or `why`.
3. **E5**: the four steps for an element that is not there, exactly one `Page.act` for `action` to pass where it is there, and a script fault that overrides any grade.
   For script errors take the simplest thing that works: each act page's own script writes a fixed marker line on `error` and `unhandledrejection`, the eval reads it as a fault, and a page without that handler is refused by code before any paid call.
   If that misses a case the audit means, say which, and only then add to `Page`. Test a handler that writes the right line and then throws.
4. **Edit #1938**: the audit's sentence in place of mine; its unit tests use a fake file system.

Then the notes: `doc-grading-guide.md` marks the comparison view and model grading as future work and says three runs for finished cases only; `results-format.md` has no `expect` for act, says no Markdown *result*, and tells the commit the run started from apart from the later commit that holds the snapshot. You may edit those two files.
E3 says that a finished result without hashes counts as *never measured*, if it does not yet.

End with `tickets/draft-7/changes.md`: each finding, the file, what you wrote. Report the path and anything you did not take.
