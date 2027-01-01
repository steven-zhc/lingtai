# 0134 — A case is built only from a list of abilities, each measured on its own; a model answers small questions and code decides

**Status** proposed · 2026-12-29 · amended 2026-12-31: an eval advises, and a person turns an ability on · partly built (0.18): the list, and the layout eval. The discussion was a session
with the operator on 2026-12-29. Until a part of this is built, what runs is
[0132](0132-a-ticket-is-accepted-by-cases-written-from-it.md) as it stands.

| Problem | Answer |
|---|---|
| Cases are written unevenly and some cannot run | they are written in steps, and may use only an ability on the list |
| A check's result cannot be trusted | each ability has its own eval cases and its own result |
| A command line or a phone is to be tested later | the way an application is reached is named, a *surface* |

This ADR says what can be verified and how cases are written.
[0132](0132-a-ticket-is-accepted-by-cases-written-from-it.md) says how they are
run and what a red one does. [0133](0133-a-prompt-is-measured-by-evals.md) says
how an eval is run, graded, compared, recorded and paid for.

## Context

The cases agent writes sentences and is told *You do not choose how a step is
run* (`packages/actions/src/acceptance-action.ts:305`). A small model then guesses
which step each sentence means. The agent that writes a case does not know what
can be checked.

On 2026-12-29 the twelve committed `cases.steps.json` files held 244 steps, and 86
of them (35%) were `look:`, which is recorded and never fails. The acceptance
tooling had filed 44 bugs of its own: 29 named the runner, 9 the translation, 5 a
seed, and 1 had no label. Some are duplicates, and not all are a prompt's fault.
Nothing says whether a change makes the checks more accurate or less.

## The flow

    ticket
      │
    design ───── 1 list the claims → 2 choose a surface and an ability for each, name the elements
      │          → the design note, where the recipe declares an agent for it
      │          a doubt that changes a result: asked here, all at once
      │
    implement ── the implementer  │  the cases agent: 3 build the cases → 4 check by code
      │
    build ────── start the application → make the data → match the elements → run → code decides
      │
    result ───── passed, failed, or cannot be tested (on the ticket's page and the PR)

## Decision

1. **A surface owns its tools and its abilities.** A *surface* is how an application
   is reached: a browser, a terminal, a phone. Everything that can be done or checked
   there belongs to it.

       surface: browser                         surface: terminal (on paper only)
         tools                                    tools
           open, screenshot, read text,             run a command, read its output and
           find an element, measure,                exit code, read a file, list and
           click, type                              search a directory
         abilities                                abilities
           a count, a state, an alignment, …        the output contains a phrase, a file
                                                    was made, the exit code is right

   - A *tool* is one basic act and judges nothing. An *ability* uses its own surface's
     tools, and code, to answer whether one thing is so. An ability's eval is what
     measures it, and is not part of it.
   - Two surfaces may each have an ability that sounds the same, such as *contains a
     phrase*. They are two entries, each with its own eval, since what they read
     differs. The code that compares may be shared.
   - The tools are the runner's. The agents that write cases are shown a surface's
     abilities and never its tools.
   - It is not called an environment. That word is the recipe's, for starting the
     application (0132 §6).
   - Code calls the tools in a fixed order. A model does not choose the next act,
     because then one case could take a different path on each run.
   - Only pages are built. No code is written ahead for another surface.

2. **There is one list of abilities for each surface.** An entry says what the
   ability can check, what it cannot, the slots to fill, how it is run, and examples
   that are right and wrong. The cases agent, the runner and the evals read the same entry. The
   list belongs to `@lingtai/verify`, which does not know Lingtai (0132 §5). The
   browser's:

   | Ability | Finds | Decides |
   |---|---|---|
   | text on the page | code | code |
   | an element's value | a model | code |
   | a count | a model | code |
   | a state (selected, pressed, expanded) | a model | code |
   | order (what comes before what, across or down the page) | a model | code |
   | a style (a colour, a size) | a model | code |
   | layout (an alignment, equal space) | a model | code |
   | appearance, from a screenshot | a model | a model, recorded only (§8) |

   Opening a page, clicking, typing and making data are **actions**. They check
   nothing, and they are measured too.

   **An ability or an action is off until a person turns it on, and what is off is never
   offered to the cases agent.** That includes every one in use on 2026-12-29: they
   all go off first and come back one at a time. One that asks a model is as a rule
   turned on after its eval advises adopting it (0133 §7), and the person may decide
   otherwise. One that is code alone is turned on once its unit tests pass. A claim that only an ability
   still off could check is marked *cannot be tested*, naming it.

   **An ability answers with where it looked, and not only yes or no.** It gives the
   rectangle of each element it read, what it expected and what it found. An action
   gives the element it acted on. The board draws these over the step's screenshot, so
   a person sees where to look, and sees when the wrong element was found.
   - The screenshot is kept as it was taken. The marks are data beside it, drawn on top
     and able to be hidden. A model that judges appearance is shown the picture without
     them.
   - The page is scrolled to what was read before the picture is taken. Where the
     elements do not fit in one window, the picture is of the whole page. Today it is of
     the window as it stands, so what was checked may not be in it.
   - The rectangles are measured again with the picture, so that a mark is not beside
     what it marks. The verdict stays the one the check gave.
   - An element that was not found has no rectangle, and the picture says so in words.
   - No model is asked for any of this. How it is drawn is
     [the board's style](../design/the-board-style.md#a-steps-screenshot).

   **A page whose stylesheet did not load from another server is not checked for how it
   looks.** Layout, order, style and appearance on it are *cannot be tested*, naming the
   stylesheet, and not a failure. Many applications fetch one from another server: both
   LocalLibrary examples fetch Bootstrap. A stylesheet of the application's own is
   different, since the change may have broken it: the page is checked as it stands, and
   what is wrong is red. No such request has failed
   yet: in the saved traces of seven LocalLibrary projects, every one of 127 requests for Bootstrap was answered.

   One that is on and later does badly in its eval stays on until a person turns it off or
   makes it record-only. **Nothing lowers it by itself.**

   **What is in use is named by the eval's `live.json`, and the list does not repeat it**
   (0133 §7). So an entry keeps `use`, and loses `passed` and `falseAlarms`. After a
   prompt or a model changes, `pnpm evals <eval> --adopt <run>` records it, and the free
   unit test on `live.json` fails where the two differ. A person decides whether to
   run the eval again or turn the entry off. A step's model is named in full for this,
   and not by an alias such as `haiku`, which moves to a new model with no change here.

   Until the list has what an ordinary case needs (open a page, make its data, click
   and type, read the page's text), this repository's recipe declares no acceptance.
   No case is written, none runs, and a person looks at a page that changed. Its
   `verify:` block is taken out before the code that reads §3's form is started.

3. **Cases are written in four steps.**
   1. *List the claims.* Each thing the ticket asks to be true, with the ticket's
      own words quoted. A claim with no quotation is not one.
      - **A claim is one fact.** *Nine segments, and implement is marked* is two.
      - Claims come from the ticket's `## Use cases`, or from what it says it wants
        where it has none. Its other sections explain a use case and add no claim.
        Code checks that each quotation is in the right section.
      - **Every use case has at least one claim, or says why it has none.** Code checks
        it, so that a whole use case is not left out unseen.
      - A claim left out because the ticket or an answer on it says so is still
        listed, marked *left out* with the reason, and shown where *cannot be tested*
        is.
   2. *Choose a surface for each claim, then one of that surface's abilities.* One
      that code decides comes first. *Appearance* says why no other fits. A claim no
      ability fits is marked *cannot be tested*, with the reason.
      - **The answer is written in this order: what would be read, the reason, and
        only then the surface and the ability.** A choice written first is only
        defended by the reason after it.
      - A claim found here to hold two facts is split, and each part is chosen for.
   3. *Build the cases.* Claims that one visit can check are put in one case. The
      case is given its data, the page to open and the actions that lead there, each
      an action on the list, and then the slots of each claim's ability are filled.
      The agent is given only the short rules of what was chosen. Code builds each
      step, and the sentence a person reads is kept beside it. Every claim is in a
      case or is marked *cannot be tested*; code checks that none was lost.
   4. *Check by code.* Only an item that fails goes back, once. A second failure
      ends as 0132 §7 says.

   Steps 1 and 2 run at `design`, before any code is written. Steps 3 and 4 run at
   `implement`, beside the implementer. Each step that asks a model asks once for
   the whole ticket, not once for each case.

   **The surface is chosen for each claim, not for the ticket**, since one ticket may
   change a command and a page. The choice is among the surfaces the project has set
   up. An environment under the recipe's `verify:` is one surface, and today every
   one is a browser; the field that names it is added with the second surface. Where
   the recipe has several environments, a claim is given one of them by its name, keeps
   that name, and its case runs there. A claim
   that needs a surface the project has not set up is marked *cannot be tested*,
   naming it. One case stays on one surface; what it needs from
   elsewhere is made by a seed.

   **`design` runs steps 1 and 2 for every ticket, whether or not the recipe
   declares an agent that writes a design note.** The path is the same each time.
   A ticket with nothing to check on a page ends step 1 with an empty list and the
   reason.

   **Steps 1 and 2 are a plugin of their own, `claims`, at `design`.**
   Acceptance is then three plugins, one for each step of the pipeline it takes part
   in:

   | Plugin | Step | What it does |
   |---|---|---|
   | `claims` (new) | `design` | lists the claims, chooses each one's surface and ability, names the elements |
   | `acceptance` | `implement` | writes the cases, from the claims |
   | `verify` | `build` | runs the cases |

   **A recipe writes one block, `verify:`, and Lingtai puts the three in place.** The
   block is what turns acceptance on; a recipe without it has none, and nothing is
   listed. No step's list names any of the three.

       verify:
         agent: claude-code      # lists the claims and writes the cases
         environments:
           web: …                # as 0132 §6

   | Plugin | Where it is put | Why there |
   |---|---|---|
   | `claims` | first at `design` | the design agent reads the names it chose |
   | `acceptance` | at `implement`, beside the implementer | it adds no wall time |
   | `verify` | last at `build` | a red check before it saves the cost of the cases |

   - The three can only be in one order, so the recipe has no way to change it and no
     way to leave one out.
   - The resolved recipe holds all three, marked as added by `verify:`. `lingtai add`,
     `lingtai doctor` and the board draw them, so nothing runs unseen.
   - `verify:` with no `agent:` is refused by name, and so is an `acceptance:` or a
     `verify:` written in a step's list. Each refusal says which lines to delete and
     which to add, because every 0.17 recipe with acceptance meets it once on
     upgrading. Nothing reads the old form, and Lingtai does not edit the file.
   - A case runs in the environment of its claims' surface. `verify.checkModel` goes
     with the translation.

   **The small model's translation is removed when this lands, with no old path
   kept.** A sentence a person writes by hand, or one the cases agent says was
   built wrongly, goes through steps 2 to 4.

   **A new attempt keeps the claims it can.** Where the ticket's text and the list's
   entries are what they were, the last attempt's claims, abilities and names are used
   again and no model is asked. In the trial two runs on one ticket did not list the
   same claims, so listing them again would move the target. A changed ticket, an answer
   written on it included, or a changed list is read from the start.

   **Where the claims cannot be listed, the ticket goes on.** After the second failure of
   a call at `design`, no case is written, and the ticket's page and the PR say *not
   accepted: the claims could not be listed*, with the reason.

   **A claim marked *cannot be tested* does not stop the ticket.** It lands, and the
   ticket's page and the PR list each such claim with its reason. Where no claim was
   tested at all, they say *not accepted: nothing could be tested*, and never
   *passed*.

   **The claims and the cases are events.** The claims, with their quotations,
   surfaces, abilities, names, questions and assumptions, are appended to the
   attempt's stream when `design` has chosen them. The cases are appended when they
   are committed, whole, at each round that changes them. The files in the ticket's
   folder stay what `build` runs (0132 §1); the event is the record of what they
   were. Today the log holds only the cases' path.

4. **A doubt is asked about before any code is written.**
   - Only a doubt that changes an expected result is asked: two readings, two
     results.
   - All questions are asked at once, those from listing the claims and those from
     the design note together.
   - Each has options and a recommended answer.
   - Before asking, the model quotes the ticket's nearest words. A doubt those words
     settle is not asked.
   - Where *appearance* is all that could check the ticket's main effect (*make it
     stand out*), the ticket does not say what to look for, and that is asked.
   - Any other doubt the model settles itself. Its assumption is shown on the
     ticket's page and in the PR, where a person can overrule it.

   The wait is the one `design` already has (`askPerson(unclear)`, 0108). A
   question belongs earlier still, while the ticket is being written. Once the
   board has a page for that (0.19), this stays as the last place to ask.

5. **Element names are agreed first and matched on the page later.** The cases
   agent still never sees the new page: a case written from the page would say
   what the page does, not what the ticket asks.
   - *Agreed:* step 2 writes a table of the elements the ticket touches, with each
     one's name, what it is, and where it is. The agent that writes the design note,
     the implementer and the cases agent all work from it. A name is the ticket's own
     word where it has one. Where it has none, the name is only what we call the
     element, and not a label the page must show.
   - *Matched:* at `build`, a step that needs one element first asks how many on
     the page fit.

   | How many fit | What happens |
   |---|---|
   | one | the step goes on |
   | several | evidence for `cases`: the description is unclear, and the cases agent may change it but not the expected result |
   | none, and the name is in the table | evidence for `code` |
   | none, and the name is not in the table | evidence for `cases` |

   All three are evidence for the judge of a red line and never its answer (0108
   §25), since the model may have missed an element or miscounted. The line goes back
   the way any red line does. A count is outside
   this table: none or several is its answer.

6. **The implementer sees neither the claims nor the cases.** It is given the table
   of names and the design note. The claims and the abilities chosen are in neither.
   The implementer builds to the ticket, not to its exam. The claims are on the
   attempt's stream (§3) and not in the worktree. After a red, the fixer is given the
   failing lines, as today (0132 §7).

7. **Checking and writing are measured apart.**
   - *Checking:* given a page and a step, is the answer right?
   - *Writing:* given a ticket, are all the claims there, is the ability right, are
     the slots right, and was a question asked where one was needed and only there?

   **The standard.** How often a case runs, when it is right, and how a run is compared and
   advised on are 0133 §7. No wrong answer is allowed: no answer, an element that is
   there and not found, and the wrong element each make a run wrong, and each is reported on its own. Where a model
   decides the result, a *miss* (a fault not found) and a *false alarm* (a fault that is not
   there) are wrong too, and are counted apart. Where code decides it, as in layout, the
   elements named rightly and a wrong result are a fault of the case or the code, and not of
   the model (0133 §6). The held-out cases count as the ordinary ones do.

   **The eval cases.** Some should pass and some should fail. Some are small pages
   made for the purpose, and some are built from a real application's own markup and
   styles, with made-up content. Each has its styles in the file, so that an eval needs
   no other server. About a third are
   held out: not looked at while a prompt is being changed, and run at the end. A
   prompt may be tuned to the ordinary cases, so their passing does not show
   that it works on a page it was not tuned to. The held-out cases show that. Whoever
   writes a case decides whether it is held out, and the held-out ones test the same
   kinds of thing as the ordinary ones. Every miss found in real use is added.

   **Layout is first**, with about 20 cases: aligned, 2 px off, a heading with
   padding, two elements that look alike, a hidden element, a missing one. It is to
   show that a faulty page fails, that three runs agree, and that a changed prompt
   can be seen to be better or worse.

   **A model's answer that does not fit its form ends the call at once.** Code repairs
   a slip that has one reading, such as a space in a field's name. Otherwise the
   call is made once more, from the start. The command's own budget flag is not relied
   on: it is read after the money is spent. The runner counts what each call cost and
   stops at its cap (0133 §8). A call ended early has no receipt, so its cost is not known:
   the eval runner counts $0.10 for it towards the cap, and reports it as unpriced.

8. **Appearance is recorded only, until a person decides otherwise.** People judge a
   set of screenshots first, and the model's answers are compared with theirs. This
   replaces waiting for twenty tickets with a `look:` (0132 §9).

## Consequences

- `design` takes longer and makes two more model calls. Each element a step needs is
  matched once more at `build`. Neither has been measured.
- Writing in steps makes fewer cases that are written wrongly. A ticket that is
  understood wrongly is helped only by a question.
- Twenty right answers show no obvious fault. They do not show that nothing will
  ever be missed. The operator accepts that.

## The trial

Steps 1 and 2 were run on 2026-12-29, before anything was built: five tickets, then
eight with a changed prompt, three times each. The expected answers were written before
each run by the session that ran it, and not by a person.

|  | First prompt | Second prompt |
|---|---|---|
| Runs with a result | 12 of 15 | 21 of 24 |
| Claims on the footer tip's ticket (#1992) | 32 to 37 | 6 or 7 |
| Questions on #1992 and #1769, which need none | 4 or 5 a run | none |

- The one ticket for a command line (#1769) was marked *cannot be tested* in every run,
  and nothing was forced on to the browser.
- The needed question, when a book with several copies is overdue, was asked in each
  run that gave a result.
- **It did not pass whole.** One claim often held two facts, and only one of them would
  have been checked. The full-width claims of #1852 were left out with only a note. The
  same claim did not always get the same ability on three of the eight tickets. The
  rules in §3 and §4 answer the first two; the evals measure the third.
- Several things changed between the prompts, so no gain can be put down to one.
- Five calls were reported at over $1 each, past a limit of $0.50. For the two on the
  second prompt the cause was found: an answer that did not fit its form, and the
  command's own retry. The first three ended the same way and kept too little to tell.

The tickets become the first eval cases for writing, once a person has read the
expected answers.

## Not in this decision

A command line or a phone; showing the cases agent the page as it was before the
change, which would start the old application once more for each ticket and is
looked at again if agreed names are not enough; appearance that can fail a ticket;
writing tickets on the board (0.19); posting the claims or the cases as a comment on
the ticket, which would follow the events of §3 and changes nothing here.

## Order of work

1. Acceptance is taken out of this repository's recipe.
2. The list of abilities, with every entry off.
3. A model call that ends at an answer that does not fit its form (§7), the eval runner,
   and the layout eval. With it, the marks on a screenshot and the page whose stylesheet
   did not load (§2).
4. A cheap trial of the riskiest part: steps 1 and 2 of §3 run once on five tickets
   that have landed, and a person reads the claims and the abilities chosen. If they
   are not good enough, this ADR changes before more is built. Done (*The trial*).
5. What an ordinary case needs: actions, the seed's params, text on the page.
6. Writing in four steps, as functions with their own evals, and nothing in the pipeline
   calls them until they are adopted. Then the one `verify:` block, the `claims` plugin,
   asking early, the names, and the translation taken out.
7. Acceptance goes back into the recipe, with the abilities that are on.
8. The rest, one at a time: values, counts, states, styles. Each is used by the next
   ticket once it is on.
9. Appearance compared with people.

The evals are built in the order of 0133.
