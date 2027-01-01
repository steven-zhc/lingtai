Title: docs(claude): an agent writes a feature ticket's use cases, and a person may leave them out
Kind: documentation
Labels: documentation, lingtai:hold
Blocked by: nothing
(size: one paragraph in one file, about five lines)

---

| | |
|---|---|
| **Problem** | `CLAUDE.md:143` says that every `feature` ticket carries a `## Use cases` section. People write tickets too, and the rule does not say that they may leave it out. |
| **Want** | The rule says who has to write the section: an agent that writes a `feature` ticket. A ticket a person wrote may be without it, and nobody sends it back for that. |
| **Fix** | Replace the start of the paragraph at `CLAUDE.md:143` with the text below. |
| **Watch out** | **Lingtai's behaviour does not change.** A ticket without the section is still `brief` (`packages/conductor/src/labels.ts:118`), so the sentences about `spec` and `brief` (`CLAUDE.md:146-150`) stay as they are. |

---

**The new text**, up to *each a sentence or two*. The rest of the paragraph and the example stay:

> **An agent that writes a `feature` ticket writes a `## Use cases` section**, after the four-row table and before the rule. A ticket a person wrote may be without one, and nobody sends it back for that. The section holds one `###` heading per use case, each a sentence or two …

**Why.** Of the 40 newest `feature` tickets on 2026-12-31, 33 have no such section. A person may write a ticket, and cannot be made to write one.

## Edges

- **A person's ticket without the section**: `brief`, as today.
- **Processes, pages, retries and cost**: do not apply. Only text changes, and no test reads it.

## Out of scope

- Making every `feature` ticket `spec`, and deriving what to check from the body. Both come later, with ADR 0134's step 6.
- The write-ticket skill, the ADRs and the public docs.

## Done when

- [ ] `CLAUDE.md` has the new text, wrapped as the lines around it are.
- [ ] The sentences about `spec` and `brief` are unchanged, and no other file is.

## Related

- #1659 decided the section and where it stands in a ticket.
