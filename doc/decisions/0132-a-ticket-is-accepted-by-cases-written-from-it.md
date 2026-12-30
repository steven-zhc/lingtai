# 0132 — A ticket is accepted by cases written from it at `implement` by an agent beside the implementer, run in a real browser at `build`, and judged by code

**Status** proposed · 2026-12-06, cases moved to `implement` 2026-12-12, seeds by kind of data 2026-12-13, optional params 2026-12-16, a seed the design names is the implementer's to change 2026-12-16, a red acceptance judged line by line 2026-12-20, how cases are written decided by [0134](0134-cases-are-built-from-a-list-of-abilities.md) 2026-12-29 and not built · partly built (0.17.0; `name?:` and `one-of:` built 2026-12-17, the design's `seeds:` list built 2026-12-16). The discussion is
[design/zh/e2e-acceptance.md](../design/zh/e2e-acceptance.md), §十二 and §十三
for the environment, the seeds and one ticket end to end; the measurements are
[experiment 018](../experiments/018-would-an-acceptance-agent-have-caught-it.md)
and [experiment 022](../experiments/022-an-acceptance-script-run-by-claude-p.md).

An attempt asks whether the code is broken (`build`) and whether it reads right
(`review`). Nothing asks whether the result does what the ticket asked. This ADR
adds that question: the ticket's **cases**, written from the ticket by an agent
that works beside the implementer and never sees its code, run against the
running application before anything lands, and decided by code rather than by a
model's opinion.

## Context

Eight tickets landed with every check green and did not do what they asked
(018). For pages, the defects were found by a style table and a checklist judged
on a screenshot, never by a unit test. 022 ran hand-written cases for #1547
step by step through `claude -p` and Playwright: red on the base 3 of 3 runs,
green on the landing 4 of 4, 29–58 s and about $0.02 a run, with one misread
value in seven.

A case needs the system to hold something before it starts: rows in a database,
a directory of files, a signed-in user. Only the project knows how to make that
state, and from a ticket's words alone an agent often cannot, so the project
supplies it as **seeds** (§12).

## Decision

1. **The cases are a file in the project's repository, in the ticket's
   folder.** A `ticket:` action at `design` names the folder, with `{{issue}}`
   in it, and it is optional: the default is `tickets/{{issue}}`. The cases are
   `<folder>/cases.md` and the design note is `<folder>/design.md`. The folder is
   relative with no `..` and must contain `{{issue}}`, refused at resolve
   otherwise (0105 §10); there is no `verify.cases`, and a `verify:` block that
   names one is refused by name, as `file:` at `design` is. `verify.example`, the
   example the cases agent is shown, defaults to `e2e/example.md`, one file for
   the whole project; where it is not there the agent is shown the generic
   example Lingtai ships, the same text `verify init` writes (§13);
   `verify.seeds`, the seed directory, defaults to `e2e/seeds` (§12), both
   relative with no `..`. The folder is the one home of the path (0104 §5):
   the cases agent writes the cases there at `implement`, the implementer may not
   change them, `build` reads them. Markdown, one `## `
   heading per use case, each line one step written as a plain sentence. Only
   `given: <seed> —— <sentence>` needs its word, because it names a seed; on any
   other line `do:`, `check:` or `expect:` is a hint and may be left out. Beside
   it is `<folder>/cases.steps.json`, the translation (§7): what the runner runs,
   one entry per sentence with the sentence's hash. Pages only, in Playwright's bundled Chromium; a phone app
   has an interface and no implementation. The file is called the cases, never a
   script: it describes, and a script is what a seed runs.

2. **Each kind of step has one owner, and the model never decides a result.**
   The table is what the translation (§7) produces; a person or the cases agent
   writes sentences, never these forms. Once [0134](0134-cases-are-built-from-a-list-of-abilities.md) is built, these
   forms are its list of abilities and actions, and that list is where a new one is
   added.

   | Step | Who | Red when |
   |---|---|---|
   | `given: <seed> —— <sentence>` | one model call chooses the chain's params from the sentence; then code calls each seed's `taken-if:` and `run:` and reads their answers (§12), no model | the seed does not take, or answers `is_error` (§12) |
   | `do: open /path` | code: navigation, no model | the page does not load |
   | `do: open /path at <W>×<H>` | code: sets the window to W×H, then navigates, no model; `at <W>` alone keeps the height at 720 | the page does not load |
   | `do: <instruction>` | the model picks one element from an AI-mode aria snapshot and one action — a click, a fill, a key, a hover, a scroll, or a switch to a tab the page opened; Playwright acts | no element matches |
   | `check: <description> <op> <expected>`, from a sentence about a value on the page (`the line of "Upcoming Copy" does not say Overdue`) | the model returns a value and the element it read it from, given the description only; code checks the value is in what that element shows, whitespace aside (or is the page's address, only when the description names the address): a text field's or text area's value, the text of a select's chosen option, `checked` or `not checked` for a checkbox or radio button, and any other element's `textContent`, then compares with `=`, `!=`, `contains`, `does not contain` or `matches` (`CheckOp`, `packages/verify/src/cases.ts:10`) (#1834). A state is read by code, not by the model: `= selected`, `not selected`, `pressed`, `not pressed`, `expanded` or `collapsed`, written unquoted (a quoted word is page text), takes only the element's ref from the model and compares the state the page declares (`aria-current` other than `false`, `aria-selected`, `aria-pressed`, `aria-expanded`; nearest on the element, its ancestors inside the control, or its first descendant) whole; an element declaring none fails and is never read as `not selected` (#1984). `count =` reads no text: the model returns the refs of the matching elements, code checks each is in the snapshot (one that is not fails the try), drops repeats and counts them (#1983); `count = 0` passes on an empty list, and the step says what was looked for. An element with neither text nor a name is not in the snapshot and so is not counted; the remedy is to give it a `title` or a label | the comparison fails |
   | `check: style <property> of <description> = <value>` (a style check takes `=` or `!=` only, `cases.ts:83`) (#1834) | the model returns the element; code reads `getComputedStyle`, resolving `var(--x)` on the same page. `overflow … = none` compares the element's box with its container's | the comparison fails |
   | `check: align <edge> of <A> and <B>` (`left`, `right`, `top`, `bottom`, `center` left to right, `middle` top to bottom) and `check: same space left and right of <A> in <B>` (or `above and below`; `<B>` is an element or `the window`) (#1988) | the model names the elements' refs, in one call, from the two descriptions and the snapshot (no edge, no axis, no screenshot); code reads their rectangles and compares, 1 px, a constant a case cannot set. A rectangle is what a person sees: the element's own box when it draws a background, a border or is a replaced element (an image, a control), otherwise the rectangle of its contents, so a heading's padding is left out; `<B>` is always its box, since its contents would enclose `<A>`. `the window` is `clientWidth` by `clientHeight`, without the scrollbar. Parsed at `cases.ts` before any operator: `align` takes exactly one unquoted ` and `, `same space` splits at the last unquoted ` in `; quoted text is a label | the edges differ by more than 1 px (the red gives both numbers), the model names one element for both, an element is hidden or has no size, or a ref is not found after two tries |
   | `look: <question>`, from a sentence only a screenshot can answer (how the page looks) | the model answers YES, NO or INVALID with a reason, from a screenshot | never, until §9 says otherwise |

   A case may have several `given:` lines; they run in order, before its first
   `do:`.

   **What a `check:` reads is decided by its subject.** The model only finds an
   element; the page as a whole, and the absence of something, are not things
   to find, so code answers them.
   - *A named thing on the page* (`the book's availability line says "2 of 3
     copies available"`): the model returns that element, code reads its text
     and compares.
   - *A group of things* (`the copies list has 3 rows`): the model returns the
     group, code counts it, `count = N`.
   - *The page* takes `contains` or `does not contain` only, and code reads
     the page's whole visible text; no model is asked. The address is read only
     when the description names it (*the address*, *the URL*); a model answer
     that is the address, for any other description, is a misread and the step
     fails on it.
   - **Prefer a positive sentence.** A sentence that can be said positively is
     (`the availability line says "2 of 3 copies available"` rather than *there
     is no "Next one back"*); a thing that is absent is `count = 0`.
   - **A negative check has an anchor.** A negative is written only on the whole
     page, `the page does not contain "X"`, and a positive check on the same
     page comes before it, proving it is that page. Without one, a wrong page or
     a misread passes it: a green that asserted nothing, worse than a red.
   - **The expected value is the page's own words**, quoted, case and
     punctuation as shown; never a word the page does not write.
   - **One check, one thing**: no *and*; two things are two checks.

   These rules are in the cases agent's prompt and `verify.example`, and the
   cases check (§7) refuses a sentence that breaks them, saying how to write it.

   Every case starts in a 1280×720 window. A size set on an `open` holds until
   the next `open` or the end of the case; an `open` without one keeps the size
   it finds. A size is set only on an `open`, because a resize under a loaded
   page is a different event from a page loaded at that size. A sentence about
   something off the page (an email, a command line, another application) has no
   translation: the runner cannot do it, and §7 refuses it.

3. **Three rules keep the implementer from passing its own exam.** The expected
   values are in the cases, written by an agent that is not the implementer and
   never sees its code, and the implementer cannot change them, nor anything
   under `verify.seeds` except a seed the ticket's design names (§7). The model is never shown the
   expected value. A value the model reads must be found in the element it names,
   or it was not read. There is no agent mode for `do:` and `check:`: the model is
   asked one step at a time and cannot take a detour.

4. **Red and green.** A failed `given:` or `do:` ends its use case; a failed
   `check:` does not, so every check reports. A `check:` that fails is read once
   more on a fresh snapshot before it counts (022 measured one misread in seven).
   A page is ready after each step when it has loaded and its snapshot has
   stopped changing; a click that starts a client navigation waits for the
   address to change. The cases are green when every use case is.

5. **The subsystem is `@lingtai/verify`, and it does not know Lingtai.** The
   model and the spend record are ports handed in. In Lingtai the model port is
   the claude-code runtime's `Runtime.run` with an `outputSchema`, as triage uses
   it, and every model call appends one `RunSpent`. `lingtai verify run <cases>`
   runs a file by hand; the other commands are §13. None is part of `pnpm test`:
   they start processes and a browser, so they are the integration half (0060 §1).

6. **Where the cases run is declared in the recipe's `verify:` block.** Once
   [0134](0134-cases-are-built-from-a-list-of-abilities.md) §3 is built, the block also names
   the agent and is all a recipe writes to turn acceptance on: the plugins §7 names
   are no longer written in a step's list.
   `verify.environments` names environments; each has `runs-on` (only `local` in
   0.17), `run: ai`, `workdir`, `ports`, `env`, `setup`, `start`, `ready`, `open`,
   `reset`, `clean` and `timeout`.
   - **Two placeholders, written `{kind:name}` and the same everywhere:**
     `{run:dir}`, a directory made for this run and removed after it, and
     `{port:<name>}`, a port declared in `ports`. They are expanded in `env`,
     `setup`, `start`, `ready`, `open`, `reset`, `clean`, a seed's `SEED.md` body
     and a `given:` sentence. A name used and not declared is refused at resolve.
     Any other `{…}` is shell text.
   - **`ports` maps each name to a value, and the value is required:** `free`, a
     port Lingtai asks the system for on every run, or an integer from 1024 to
     65535. Anything else, an empty value included, is refused at resolve. There
     is no primary port. A number is the port wanted, not a promise: when it is
     held, by another run or any program, Lingtai takes a free port instead and
     the environment log says which. Nothing is locked, and every placeholder
     carries the port the run actually got.
     A port that is not HTTP (a database's) is marked `/tcp`, as in `db: 5432/tcp`
     or `cache: free/tcp`; §12 says what that opens.
   - **`ready` is a URL or a list of them;** the run starts when every one
     answers. **`open`** is where the browser starts, and a `do: open /path`
     is on its origin: a path beginning with `/` goes to the application's root, even
     when `open` carries a path of its own (`/` itself goes to the site root).
   - **`reset` and `clean` keep cases apart.** `reset` runs before every case but
     the first and returns the data to what `setup` left, without restarting
     `start`; with no `reset`, the whole environment is stopped, `{run:dir}`
     removed, and `setup` and `start` run again between cases. A `reset` that fails falls
     back to that restart for the case, and the log says so. `clean` runs once
     after `start` is stopped, on a failure too, and removes what lies outside
     `{run:dir}` (a database `setup` created); a `clean` that fails is written to
     the log and changes no verdict. So every case starts from clean data.
   - The conductor starts and stops an environment, never an agent, and an
     environment holds only one-off values, never a real secret. The processes
     see `PATH HOME TMPDIR LANG USER LOGNAME` and the declared `env`.
   - **An environment failure** is `setup` failing, a restart failing, `start` exiting,
     a `ready` not answering, or the cases not parsing. It goes
     to a person and buys no fix round (0108 §18).

7. **In the attempt.** This is what runs today. [0134](0134-cases-are-built-from-a-list-of-abilities.md)
   changes how the cases are written: the claims and their abilities are chosen at
   `design`, a doubt is asked about there, code builds each step in place of the
   small model's translation, and `build` matches the element names agreed at
   `design` before a step runs. When it is built, this section is edited to say so.
   - **`implement`: two agents start together.** The `acceptance: <runtime>`
     plugin (0105 §2) is declared at `implement:` beside the implementer's
     `agent:`; at `design` it is refused by name, the refusal saying it moved.
     - **The implementer** writes the code as before. It is not shown the cases,
       which do not exist yet in its first run, so it builds to the ticket rather
       than to the cases. A change to the cases file, or to anything under
       `verify.seeds`, is `AgentFailed` (0108 §21), in the first run and in every
       fix round, with one exception below. The paths are the ones the attempt's own recipe named, so a
       recipe edited mid-attempt does not move them.
     - **A seed the ticket changes is the implementer's to change.** A ticket
       may be about a seed: a param made optional, a command fixed, a seed
       added. `design` reads the ticket and decides whether it is; where it is,
       the design note opens with a frontmatter line naming each directory
       under `verify.seeds` the ticket changes or adds, `seeds: [pr-history,
       ticket]`. The check passes a change inside a named directory and still
       makes any other change under `verify.seeds` `AgentFailed`: the model
       decides which seeds, and a rule holds the implementer to its list. The
       list is the one `design` committed, recorded on the attempt's stream,
       so the implementer editing the note changes nothing; no `design` step,
       no note, or a note without the line names none. The cases are never on
       the list.
     - **The cases agent** is given the ticket's body, the design note
       (`<ticket folder>/design.md`, when `design` wrote one), the example (§1)
       and the frontmatter of every `SEED.md` under `verify.seeds`. It does not
       see the implementation or a browser, and it does not touch the worktree:
       it answers with the cases as text, choosing a seed for each `given:` and
       writing the sentence that says what that case needs; a case that needs no
       prior state has no `given:`.
     - Both runs belong to the attempt's one stream, and the conductor appends
       their events one at a time: two actions appending to one stream at once
       lost the race on every attempt at `design` (#1722), and running side by
       side must not bring that back.
   - **The cases are checked before they are committed.** Lingtai parses the
     answer, then gives it to a small model (`verify.checkModel`, Haiku by
     default) with §2's table: every step must be one the runner can do, and
     nothing off the page (§2) may be written as a step. The same call
     translates each sentence into one or more of §2's forms: an action, a value
     code compares, or a question for a screenshot. One sentence may become
     several steps, run in order (#1834). A keyword on the line is a hint it
     weighs, not a rule. The translation is written to
     `<ticket folder>/cases.steps.json`, each entry with its sentence's hash, so
     a step runs the same way on every build. An entry that split its sentence
     holds `steps` instead of `step`, and a one-step entry keeps `step`, so a file
     written before this stays byte for byte (`packages/verify/src/translation.ts:24`).
     A part that does not parse refuses the whole line and names the part
     (`translation.ts:358`). A use case of nothing but `look:`
     steps is allowed: it walks the flow and leaves a screenshot per step for a
     person to judge on the board. A refusal
     goes back to the cases agent with the steps named, once; a second refusal is
     an environment failure (§6), a person's, and buys no fix round, since a case
     the runner cannot do says nothing about the code. Once both agents have
     finished and the check has passed, Lingtai commits the cases and their
     translation alone, `<ticket folder>/cases.md` and `cases.steps.json`, as
     `test(acceptance): the cases for #<n>`. Both are the cases wherever this ADR
     says so: the implementer may not change either, and review leaves both out.
     The PR's body shows each sentence beside its translation.
   - **A sentence whose hash has no entry** (edited by hand, or a file written
     before this) is translated when a person's `verify run` reaches it, and
     the entry is written back to the file, so the next run is the same run. At
     `build` it fails its step by name: `build` never translates and never
     writes into the attempt's worktree.
   - **No seed fits:** on a `spec` ticket the attempt stops at `implement` for a
     person, the board saying which state is missing; a `brief` ticket may
     answer `no-cases` and say why. Once cases are built from claims, neither stops:
     the claim is marked *cannot be tested* and the ticket goes on
     ([0134](0134-cases-are-built-from-a-list-of-abilities.md) §3).
   - **`review`:** the cases file is left out of the reviewed diff, in the first
     review, the re-review delta and the since-merge diff, and the prompt says it
     exists and is not the reviewer's. A change to a seed the design named
     stays in the diff, and the prompt names the list: a seed change the ticket
     does not call for is a blocking finding. The review does not read the cases: a
     finding on a file `implement` may not change can only end in a dispute. The
     path is the attempt's own, and where there is none (no block, an unreadable
     one, a path that escapes) the diff is whole and the prompt says nothing. The
     fixer is still given the whole diff.
   - **`build`:** the `verify: <environment>` plugin runs the ticket's cases after
     the `run:` checks. A red is `acceptance-red`, judged line by line where the
     recipe declares a judge for it and answered as `red` by `fixRefusal` where it
     declares none ([0108](0108-a-refusal-buys-a-round.md) §25). Where there is no
     judge the fixer is given the failing step, its screenshot's path and the
     model's reason, or for a seed that did not take, the seed's log and the rule
     that a seed the design does not name cannot change. It is not run on the base (0108 §13): cases written
     for a ticket are red there by design.
   - **Red: both agents run again, each on its own files.** A red `verify:` is
     `acceptance-red`, and where the recipe declares a judge for it, the judge
     says which failed line is whose and which agent runs
     ([0108](0108-a-refusal-buys-a-round.md) §25). Where it declares none, every
     fix round after a red `verify:` runs the fixer and the cases agent together.
     - The fixer is given what it is given today and changes the code. A step
       it believes is wrong it answers with `Disputed`, naming the line; that is
       no longer a person's at once but is handed to the cases agent.
     - The cases agent is given the failing step's sentence and its
       translation, its screenshot and the model's reason, the fixer's
       `Disputed` if there is one, and the ticket's body. It answers one of
       three things: *the cases stand*, *line N changes, because the ticket says
       …*, quoting the ticket, or *line N is mistranslated*, saying how, which
       translates that sentence again and changes nothing else. A change without
       a quotation is refused. A changed line is translated again, an unchanged
       one keeps its entry, and a changed file is checked as above and committed
       alone as `test(acceptance): the cases for #<n>, round <k>`, and the PR's
       body lists every round's changed lines and the quotation behind each,
       because a cases agent that has seen a screenshot of the implementation
       can be drawn to describe it.
     - A round in which neither agent changed anything reaches a person. The
       round counts as one fix round, as today.
     - **A person's answer that changes the cases is the cases agent's alone.**
       Triage marks such an answer `"target": "cases"`; when any answer picked
       carries it, the `implement` that continues the answered wait (whichever
       step asked) runs the cases agent and no implementer. Each of its edits
       quotes the `lingtai:answer` section, and nothing else in the ticket.
       Edits that leave the cases as they are are not proof the answer was
       applied: only the answer's own commit is. `stand` is refused there, as
       are a reply that cannot be read and cases a person wrote: each ends the
       step as `EnvironmentFailed` marked `answerRefused`, which the person is
       told and which triage never asks about, so it spends no `personAsks`.
       The commit is `test(acceptance): the cases for #<n>, answered <key>`.
       An answer that mixes targets runs the cases agent first and alone, then
       the implementer alone as the next visit of the step; one that names no
       target is the implementer's as ever.

8. **A ticket is `lingtai:spec` or `lingtai:brief`.** At `admit`, Lingtai adds one
   of the two labels by a fixed rule: kind `bug`, or no `## Use cases` section, is
   `brief`; anything else is `spec`. A person's label wins and is read again at
   every `admit`; Lingtai adds a label and never removes one.
   - **`spec`:** red after the fix rounds is a person's.
   - **`brief`:** the cases agent may write no cases and say why. Red after
     the fix rounds lands anyway, and the PR's body says *acceptance not passed*,
     with the use cases and their screenshots.
   - **A change to the verification path is not run by acceptance, `spec` or
     `brief`.** The cases run in the conducting daemon's process, on the copy of
     the runner it loaded at start, so the old runner would judge the new one. If
     the diff touches a file in `VERIFICATION_PATH`
     (`packages/actions/src/verification-path.ts`, a constant of the daemon and
     never read from the worktree), `build`'s `verify:` passes with *acceptance
     skipped: this change is the verification path*, naming the files, and the
     unit tests are the check. A diff read that fails runs the cases as before.
     The PR's body says so with the use cases that did not run, and `lingtai
     status` and `lingtai doctor` name the restart owed — the newest commit in
     `<daemon's start commit>..<base>` that touched the path — until the daemon
     starts from a commit that has it.

9. **`look:` is observed before it decides.** A `look:` is what the
   translation (§7) makes of a sentence only a screenshot can answer. Each one appends
   `AcceptanceLooked` to the pass's stream — the cases, the use case, the step,
   the verdict, the reason, the screenshot's path and `mode: observe`. The
   model's answers are compared with people's on a set of screenshots
   ([0134](0134-cases-are-built-from-a-list-of-abilities.md) §8), and a person then
   decides whether it becomes a gate. Making it one changes `mode`, not the event.

10. **A run's result is written in Allure's format, and Lingtai has none of its
    own.** Each run writes `allure-results/` under
    `~/.lingtai/runs/<project>/<runId>/verify/`: one result per use case, one step
    per line of the cases, each step's screenshot attached, and `trace.zip`
    attached to its use case. A failed `given:`, `do:` or `check:` is `failed`; a
    case the environment kept from running is `broken`, Allure's word for *could
    not be tested*, which is §6's environment failure. A `look:` is a step that
    always passes, its verdict and reason attached. Beside it, `environment.log`
    holds `setup`, `start`, `reset` and `clean`, and `seeds.log` every command a
    seed ran, its exit code and the end of its output. Lingtai reads the same
    files back — for red or green, for the fixer's brief, for the task page — so
    there is one format, and any tool that reads Allure can show a run.

    **Evidence is kept for thirty days.** The `verify/` directory is not deleted when the ticket
    lands, because a person reads it when the PR is reviewed; reconcile removes a directory older
    than thirty days. The task page's attempt tab links to it, and the board
    serves only the files in that directory, by name.

11. **Exporting cases to Playwright code is Playwright's generator's.** Once
    the cases are green, the generator agent is given them as its plan and writes
    a `.spec.ts` beside them. The healer is not used: its instructions let it
    change expected values.

12. **A seed is a directory that describes itself, and makes one kind of
    data.** Each directory under `verify.seeds` holds a `SEED.md` and the files
    it uses (a command, SQL, a directory to copy). `SEED.md` opens with
    frontmatter — `name`, `description` (what it makes and when to use it),
    `needs`, `params`, for a kind that repeats `repeats`, and the two commands
    `run:` and `taken-if:` — and its body says, for people and for the agent that
    writes seeds, how the state is made and why. Lingtai knows no kind of data and
    no language: SQL, a copied directory, the application's own API or CLI, Python
    or Node are all what the two commands do inside. Lingtai only knows how to
    call them and how they answer (*The contract*, below).
    - **One kind of data, its state in params.** A seed makes one kind of the
      application's data — a project, a ticket, an attempt — never a scenario.
      What state that data is in is a param, not part of the name:

      ```
      name: attempt
      description: An attempt on one ticket that ran to a step; it may go red at one.
      needs: [ticket]
      params:
        project: the project's name
        ticket: the ticket's number
        until: the last step that ran and passed, for example review
        red: the step that went red, for example build
        evidence?: the red step's evidence, as written
        worktree?: the worktree path on the admit row
      one-of: [until, red]
      ```

      A new state is a new param on the seed that makes that data; only a new
      kind of data is a new seed.
    - **A param may be optional, and two may be alternatives.** A param written
      `name?:` is optional; `one-of:` names params of which exactly one is
      given, and each of them is optional. Every other param is required, and
      the params call (Composing, below) gives it a value, making one up like
      the description's example when the sentence names none. An optional param
      the sentence does not call for, or one the sentence says there is none of
      (*none closed*), is left empty (`""`), never given a stand-in such as
      `none`, `0` or `n/a`; of a `one-of`, the one the sentence calls for is set
      and the others are left empty. The seed's commands read an empty value as
      not given. Which params are optional is read from the frontmatter, never
      from a description's wording.
    - **Needs.** `needs` names, by seed name, the seeds whose data must exist
      first; absent, it needs nothing. A `needs` that names no seed, or a cycle,
      refuses the seed when it is read, with the reason, as a malformed
      `SEED.md` is refused today. A seed named in another's `needs` must end in
      `taken-if:`, since its state is checked before it runs, where no page is
      open; one ending otherwise is refused.
    - **Composing.** A `given:` line names the lowest seed (`given: attempt
      <sentence>`). Lingtai walks `needs` up from it; the order comes from
      `needs`, read by code. Then, before anything runs, one call of the build
      model is given every seed's `params` in that chain and the sentence, and
      the earlier `given:` lines of the same use case that took, each with its
      expanded sentence and the params every seed of its chain ran with (a seed
      one of them made keeps those params unless the sentence asks for another
      one; the first line of a use case is given none, and the next use case
      starts again with none), and answers each seed's params (`project: {project: demo}`, `ticket:
      {project: demo, number: 201}`); the chain and its params are printed. Then
      from the top, each seed is called as *The contract* says, with its params.
      A second `given: attempt …` in one case therefore does not make the same
      attempt again, and does make a different one. A param name is lower-case
      letters, digits and `_`.
    - **A kind that repeats names the param that tells one row from another.**
      Two rows with the same visible attributes are normal for some kinds (a
      book's copies), and a `taken-if:` that asks only "is there one like this"
      skips the second `given:` that asks for another. Such a seed declares a
      required param that tells the rows apart, its `taken-if:` answers for it, and
      the frontmatter says `repeats: <param>` — read from the key, never from
      a description's wording. The reader refuses `repeats:` that names no param
      or an optional one. Whether `taken-if:` tells the rows apart is proved by
      behaviour when the seed is written (*Proving a seed*), never by reading it.
    - **A missing parent is said, never made.** A seed's `run:` that finds its
      parent's data absent answers `is_error`, its message naming the seed to
      run first; a seed never makes its parent's data. When no seed makes a kind of data a chain
      needs, `seed run` and `verify:` stop and name the missing kind, and a
      person adds it with `seed write`.
    - **The contract.** A seed is two commands, called; Lingtai never reads
      what is inside them.
      - *Calling.* `run:` makes the data and `taken-if:` says whether the data
        for these params is there. Each runs in the seed's own directory, with
        each param an environment variable of its own name, its value as given;
        an optional param not given is `""`. Several params are several
        variables, so nothing is joined or split.
      - *Answering.* The last line a command prints is one JSON object:
        `taken-if:` answers `{"taken": true, "message": "…"}` or
        `{"taken": false, "message": "…"}`; `run:` answers
        `{"made": true, "message": "…"}`; either answers
        `{"is_error": true, "message": "…"}` when it could not do its work. A
        last line that is not such an object is `is_error`. The exit code says
        nothing about the data; a command killed at the timeout or on a signal
        is `is_error`.
      - *Using it.* From the top of the chain, each seed's `taken-if:` is
        called first: `taken: true` skips it; `taken: false` calls `run:`, then
        `taken-if:` again, which must answer `taken: true` or the line did not
        take; `is_error` from either stops the line with its message, and is
        never read as *not there*. Every `taken-if:` is a pre-check.
      - *Where it runs.* Both commands run in the sandbox (0127), which is Lingtai's process and holds no credential:
      it may write only `{run:dir}`, the seed directory is read-only, it sees the
      environment's `env` and nothing of the conductor's, and it reaches no host
      but this machine. HTTP reaches only the ports this run declared, through the
      sandbox's proxy, with `no_proxy` cleared so a client does not go round it.
      A `/tcp` port cannot be opened alone, since a database client does not use
      the proxy: when the environment declares one, the commands may reach every port
      on this machine, and `seeds.log` and the report say so. Every command, its exit code and its whole output
      go to `seeds.log`.
    - **Proving a seed.** `seed write` and `verify init` prove a seed in one
      environment: `taken-if:` answers `false`; `run:` answers
      `made: true`; `taken-if:` answers `true`; `taken-if:` with params no line
      has made answers `false`; and for a seed with `repeats:`, `run:` with that
      param changed makes a second row, which `taken-if:` then answers `true`
      for. A step that answers otherwise goes back to the agent with that answer.
      This is what proves a check answers for its params, in any language.
      `verify init` writes its example seed however the proof ended: one not
      proven carries a note saying which step answered wrong, or that it could
      not be proven. The proof is stopped as any run is, and a step lost to the
      stop is said as *could not be proven*, never kept by a rule of its own.
    - **Signing in.** A seed that signs in writes its cookies to
      `{run:dir}/cookies.txt` in curl's `-c` format, and Lingtai loads them into
      the browser before the case's first `do:`.
    - **Taking.** A seed has a `taken-if:`. The lowest seed of a chain may add
      `taken-when: <what a page shows>`, which Lingtai checks in the browser once
      the cookies are loaded, the model answering YES or NO, after `taken-if:`
      has answered. A seed that does not take is a red
      line, not an `environment` failure; the exception is 0108 §25's own, a seed
      whose log shows the environment itself down, which is `environment` (§18).
      Where a judge is declared it may rule the line `tooling`, which needs the
      seed's refusal in its own words as evidence; the line is then blocked, the
      PR and the page name the seed, and the attempt goes on (0108 §25 has the
      four causes and the blocking). Where none is declared it is
      answered as `red`, as in §7.

13. **Commands that make seeds easy to write.**
    - `lingtai verify init` reads the project (`package.json`, compose files,
      `.env.example`, migrations, the README's running instructions), drafts
      `verify.environments`, starts it once until `ready` answers, and gives the
      draft to a person to confirm; it writes one example seed, writes the
      generic example at `verify.example` where nothing is there, and puts the
      `write-seed` skill in the project's `.claude/skills/`. It works in a
      worktree cut from `branch.personal` (`main` in a solo project) and the
      agent reads that worktree, never the checkout. On the person's yes the
      three files are committed in one commit and pushed to that branch with
      `seed merge`'s lease, each added by path with `git add -f` because
      `.claude/` is ignored on many machines; a file already on the branch is
      left alone and said; and only then is the recipe written, so a refused
      landing leaves the recipe as it was. Nothing is written to the person's
      checkout, and a landing branch checked out there is refused first. One
      `verify init` per project runs at a time.
    - `lingtai seed run "<sentence>" [--name <seed>]` starts a fresh
      environment, chooses the lowest seed (or takes the one named), saying why,
      prints its chain (`project → ticket → attempt`), runs it saying of each
      seed whether it took or was skipped, and leaves the application open at
      that state.
    - `lingtai seed write "<sentence>"` runs an agent with the `write-seed`
      skill on a new branch `seed/<name>` in a worktree of its own: it writes the
      seed, proves it (§12, *Proving a seed*) until every step answers as it should, commits, and prints the
      diff. The agent first looks for the seed that makes that kind of data and
      adds a param to it; it writes a new seed, with its `needs`, only for a
      kind of data no seed makes. `lingtai seed merge <name>` merges that branch
      into `branch.personal`, or `main` in a solo project, so attempts started
      after it see the seed. Neither touches the person's checkout.
    - `lingtai seed drop <name>` removes the worktree and branch of a seed not
      wanted. `lingtai seed list` prints the seeds that branch has as pushed, each
      name and description with its `needs` and params under it, and each
      directory that was refused with the reason; `lingtai seed show <name>`
      prints one seed whole. Both read a worktree cut as `seed run` cuts its
      own, and neither touches the person's checkout; `--here` reads the
      current checkout instead.
    - The skill orders where a seed should get its state: the application's API,
      then its CLI or its framework's seeding, then SQL, then a copied directory.

## Consequences

- A ticket with cases costs one more agent run at `implement`, beside the
  implementer and so adding no wall time, one small model run to check the
  cases, the cases agent again in every fix round after a red `verify:`, and at
  `build` about $0.02 and 30–60 s, plus one
  small model call per `given:` line for its chain's params (making the data
  calls no model), plus the application's start: about 60 s for
  the board in a fresh worktree, and that again between cases when an
  environment has no `reset`.
- A recipe that declares no `acceptance:` and no `verify:` behaves as before.
- `{tmp}`, a bare `{port}`, an environment's `seed:` and `verify.scripts` are
  refused, each naming its replacement; nothing reads the old forms.
- Many small `claude -p` calls run on the person's subscription. Whether that is
  ordinary use is to be confirmed with Anthropic before 0.17 ships.

## Not built yet

A cache of located elements; the export (§11); `runs-on: docker`, reading the
project's compose file; `look:` as a gate; a step that uploads a file, added
once a project's page needs one; refusing to claim a `spec` ticket that has no use cases (it
needs 0.18's drafting page); the cases agent writing a missing seed itself;
snapshot seeds; replaying `seeds.log` without a model; steps for a CLI; phones.
Built: `name?:` and `one-of:` in a seed's params (§12), which the params call reads
instead of the descriptions' wording; the design note's `seeds:` list and the
check that lets the implementer change the seeds it names (§7).
