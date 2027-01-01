raw: Write one small ticket draft: `CLAUDE.md` says who has to write use cases

This belongs to another meeting than the eval tickets. The design is approved: `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-31-missing-use-cases/solution.md`. Read it, `CLAUDE.md` (the ticket part, from line 143) and the write-ticket skill.

Scope, decided: only step 1 of "什么时候做". `CLAUDE.md:143` says that a `feature` ticket carries a `## Use cases` section. It becomes: an agent that writes a `feature` ticket writes the section; a ticket a person wrote may be without it, and nobody sends it back for that.

Mind this
- Today's behaviour does not change with this ticket. A ticket without the section is still `brief` (`packages/conductor/src/labels.ts:118`), and `CLAUDE.md` has to stay true about that until the later part lands. Do not describe the later behaviour as if it were there.
- Look whether another text that agents read says the same rule (the write-ticket skill, for one). If leaving it would contradict the new sentence, say so in your report and propose the smallest scope that is not contradictory. The approved design names only `CLAUDE.md` for this step.
- Check with a search on GitHub that no open ticket already does this.

Form: the repository's ticket rules, the right kind label for a docs-only change, `lingtai:hold`, size stated, as short as it can be. Include the proposed new sentences.

Write only `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-31-missing-use-cases/tickets/U1.md`. No code, Git, GitHub writes or other file. Finish with worker_done: the path, what you found about other texts, and anything only the owner can decide.
