I'm not writing a design note for #1901. The ticket already names the exact four lines and the wording to use, so there is no design decision left to make. A note would only repeat the ticket.

I checked each line in the worktree and the text is what the ticket quotes:
- `doc/fit.md:30` says "[ten steps](concepts.md)".
- `doc/zh/fit.md:35` says "[十个步骤](concepts.md)".
- `doc/from-symphony.md:25` says "An attempt is ten fixed steps".
- `doc/plugins/index.md:3` says "A pass is ten steps".

The two English ones in `doc/from-symphony.md` and `doc/plugins/index.md` run onto the next line. Whoever makes the change may need to rewrap those sentences, but that is ordinary editing, not a design question.

No test under `apps/site/unit` reads these four lines. "Ten steps" also appears in `scripts/the-attempt.py` and in the test name in `apps/site/unit/events.test.tsx:34`. Neither file is in the ticket, and its "Watch out" row says not to widen the change, so both stay as they are.

No seed under `e2e/seeds` is touched, so the note needs no frontmatter, and the ticket's edges leave nothing for a person to decide.
