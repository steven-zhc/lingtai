raw:
# A ticket with no use cases is held to its claims

## 1. Problem, facts, assumptions, missing evidence

**Problem.** A person's `feature` ticket without `## Use cases` is `brief`, so a failed acceptance lands anyway. Success: no format demanded, stated wants binding, few questions, inventions marked.

**Facts** (`HEAD` is `c3b2f0d2b`):
- No section means `brief` (`packages/conductor/src/labels.ts:115-119`).
- ADR 0134, not built, lists claims from what such a ticket "says it wants" (`0134:143-145`) and lets an unlistable one go on (`:232-234`). It gives no mode.
- Under 0134 a missing seed stops neither mode (0132 §7): only red differs.
- The mode label is added at `admit`, never removed, and a later `admit` cannot tell it from a person's (`AcceptanceModeDecided`, `packages/domain/src/events.ts`).
- Today `build` accepts "no cases" only for `brief` (`packages/actions/src/verify-action.ts:396-397`).
- 7 of the 40 newest `feature` issues have the section. No open issue here wears `lingtai:brief`.

**Corrections.** The design prompt's "not a question in itself" concerns a missing `## Edges`, not use cases. `doc/council/workflow.md` is absent at this commit.

**Assumption.** 0134's claims are the "derived use cases".

**Missing.** No log evidence on derived claims. The trial's #1992 and #1852 had the section. How many of the 33 change a page, and listing cost, are unknown.

## 2. The design

**In brief:** kind `bug` is `brief`; every other ticket is `spec`. The claims `design` lists are what holds it; with none, the page says *not accepted*.

**1. Mode.** Decided at `admit`, as now: person's label, else `bug` → `brief`, else `spec`. Without the section, the label is `lingtai:spec`, the event `AcceptanceModeDecided {mode: spec, by: rule, reason: no-use-cases}`, and the board reads "Acceptance is spec, by the rule". After `design`, 0134's claims event, with a new `derived` flag, shows the claims or *not accepted*; the mode stays.
*Reason:* red needs a case, and a case needs a claim, so nothing is decided twice. *Refused:* deciding after `design`, because turning `brief` into `spec` means removing a label. *Cost:* `spec` no longer implies a check ran.

**2. Too thin.** The ticket asks for something a person would see, and none of its words say **what they should see**; or only *appearance* could check it. Step 1 quotes the visible request and marks which claims state its result; code asks when none does.

Not too thin:
- nothing to see on a page: empty list with a reason, *not accepted: nothing could be tested*;
- an ability is off: *cannot be tested*, Lingtai's gap;
- listing failed twice: goes on, *not accepted*.

So 0134 §3 covers a failed listing, §4 a hole found. Two readings stay as in §4. All questions share one wait; a thin one always offers *there is nothing to check on a page*. *Refused:* asking because the section is missing.

**3. The page.** The *Use cases* tab, from `design` on, headed *Derived by Lingtai: this ticket has no Use cases section*: each claim with its quoted words and state, then the cases, assumptions and answers.
To correct one, a person writes into the ticket: edit the issue, or on a red check use *Write it into the body & start a new attempt*. Anything that leaves the text alone keeps the wrong claim; the page says so. *Refused:* an edit button per claim, a second source of truth.

**4. Later events.**
- New attempt, same text: claims and assumptions are reused.
- Edited body or answer: listed afresh. A running attempt keeps its claims.
- Unclear answer: if the hole remains, ask again, naming it. The `personAsks` bound ends with a person, never a guess.
- No answer: the wait stays open.

**5. Wording:** see section 5.

**6. Measurement.** In 0134 §7's *writing* eval, add about 12 tickets without the section, a third held out: clear, thin, nothing on a page, two readings, a doubt the words settle, and documentation or command-line work. A person writes the expected facts and their source words. Code fails a missing fact, an extra claim or a wrong question; step 3's slots check expected values. Three runs must pass. Corrections made in real use become cases. *Refused:* a model judging claims.

## 3. The cases

"Questions" means the thin and two-readings tests; "—" means either.

| Kind | Section | Claims | Person's label | Mode | Asked | Red |
|---|---|---|---|---|---|---|
| bug | — | found | none | brief | questions | lands, *not passed* |
| other | yes | found | none | spec | questions | to a person |
| other | none | found | none | **spec (new)** | questions | to a person |
| other | — | thin | none | spec | what should be seen | once answered, to a person |
| any | — | none on a page | none | by kind | nothing | none possible |
| any | — | none testable | none | by kind | nothing for an off ability | none possible |
| any | — | listing failed | none | by kind | nothing | none possible |
| any | — | found | spec | spec | questions | to a person |
| any | — | found | brief | brief | questions | lands, *not passed* |

## 4. Failure and edge cases

| Case and rule | Test |
|---|---|
| `spec` with no cases must pass as *not accepted*, never *passed*; today it fails | unit, `verify` |
| A quote that is absent, or from `## Out of scope` or `## Related`, refuses the claim | unit |
| A claim saying more than its quote escapes code | eval; quote shown |
| An old `lingtai:brief` label stays until a person removes it | unit, mode rule |
| Same text on a new attempt calls no model | unit |
| A new attempt from the home card writes recommended answers into the body (0118 §6) | existing |

## 5. Order of work and exact words

**Now, one small ticket.** In `CLAUDE.md` and `.claude/skills/write-ticket/SKILL.md`, "A `feature` ticket carries" becomes "A `feature` ticket may carry", then add: "An agent writing a ticket writes the section; a person need not, and its absence is not an error." The `brief` sentence stays, being still true. Also fix the skill's stale "at `design`" to "at `implement`".

**With step 6**, once the eval passes: claims with the quote rule, thin test and flag; `labels.ts:118` `brief` → `spec`; `verify` reads the claims result; the page. Words:

- **0132 §8, `CLAUDE.md`, the skill:** "kind `bug`, or no `## Use cases` section, is `brief`; anything else is `spec`" → "kind `bug` is `brief`; anything else is `spec`, with or without a `## Use cases` section".
- **0132:** delete "the cases agent may write no cases and say why" and, under *Not built yet*, "refusing to claim a `spec` ticket that has no use cases (it needs 0.18's drafting page)".
- **0134 §3, add:** "With no `## Use cases`, a claim may quote the title or any part of the body but `## Out of scope` and `## Related`; the list is marked *derived*. An answer in the body may always be quoted. Claims do not change the mode. For derived claims the PR gives counts, not text."
- **0134 §4:** replace the *appearance* bullet with "A ticket is too thin where it asks for something a person would see and none of its words say what they should see, or only *appearance* could check it. It is asked, and *there is nothing to check on a page* is always an answer."
- **0134 §4:** "on the ticket's page and in the PR" → "on the ticket's page; the PR shows it too unless the claims are derived, when it gives the count".
- **Also:** 0118 §2's tab appears "where an attempt has claims or results"; `doc/acceptance.md`, `doc/tickets.md` and their Chinese pages take the new rule.

## 6. Costs, limits, cuts, decisions

**Cost:** no model call beyond 0134's; wrong derived claims will cost fix rounds and waits.
**Limits:** a wrong claim that passes lands unless someone looks. Nothing happens where acceptance is off.
**Cut first:** claims shown before results, then PR counts.

**Open decisions for the owner**
1. "Board only" conflicts with 0134's "and the PR". I followed "board only", but a GitHub reader may not reach the board. Should the PR show the text, marked derived?
2. The rule also covers `tech-debt` and `documentation`. Is that meant?
3. A recommended answer can become ticket text unread. Accept that for thin tickets?

## 7. Fit

- **Architecture and ADRs:** no new process, writer, projection or event type beyond 0134's; one field. It amends 0132 §8 and 0134 §3–4.
- **Scale:** N/A. **Needless complexity:** removes one condition.
- **Security:** derived text comes from the ticket, so render it as plain text.
