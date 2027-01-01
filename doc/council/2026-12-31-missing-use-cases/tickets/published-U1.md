| | |
|---|---|
| **Problem** | `CLAUDE.md:143` says that every `feature` ticket carries a `## Use cases` section. People write tickets too, and the rule does not say that they may leave it out. |
| **Want** | The rule says who has to write the section: an agent that writes a `feature` ticket. A ticket a person wrote may be without it, and nobody sends it back for that. |
| **Fix** | Replace the start of the paragraph at `CLAUDE.md:143` with the text below, and change one sentence in each of the two other texts that state the rule. |
| **Watch out** | **Lingtai's behaviour does not change.** A ticket without the section is still `brief` (`packages/conductor/src/labels.ts:118`), so the sentences about `spec` and `brief` (`CLAUDE.md:146-150`) stay as they are. |

---

**The new text**, up to *each a sentence or two*. The rest of the paragraph and the example stay:

> **An agent that writes a `feature` ticket writes a `## Use cases` section**, after the four-row table and before the rule. A ticket a person wrote may be without one, and nobody sends it back for that. The section holds one `###` heading per use case, each a sentence or two …

**The two other texts**

- `.claude/skills/write-ticket/SKILL.md:15`: after the sentence that starts *A `feature` ticket carries this section*, add: *A ticket a person wrote may be without it: do not add it when you only edit one.*
- `doc/acceptance.md:23`, a public page: *carries* becomes *can carry*, as `doc/tickets.md:41` already says *can add*.

**Why.** Of the 40 newest `feature` tickets on 2026-12-31, 33 have no such section. A person may write a ticket, and cannot be made to write one.

## Edges

- **A person's ticket without the section**: `brief`, as today.
- **Processes, pages, retries and cost**: do not apply. Only text changes, and no test reads it.

## Out of scope

- Making every `feature` ticket `spec`, and deriving what to check from the body. Both come later, with ADR 0134's step 6.
- The ADRs, and anything else in the write-ticket skill and the public docs.

## Done when

- [ ] `CLAUDE.md` has the new text, wrapped as the lines around it are, and the two other sentences are changed.
- [ ] The sentences about `spec` and `brief` are unchanged, and no other file is.

## Related

- #1659 decided the section and where it stands in a ticket.

<!-- council 2026-12-31-missing-use-cases U1 -->
