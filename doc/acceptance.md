# Acceptance

*The agent that wrote the code says it is done. Who says it is right?*

An agent's change can pass every test and still miss what the ticket asked. It wrote those tests itself, so they check what it built, not what was asked. It is a student setting and marking their own exam: the score proves nothing.

Lingtai's acceptance holds one standard: the ticket.

## The ticket decides

When a case goes red, either the code is wrong or the case is. If whoever writes the code may also change the cases, there is always a way to turn red into green.

The implementer may not edit the cases. If it thinks a line is wrong, all it can do is mark it `Disputed`; the judge rules again with that objection. A cases agent that changes a line must quote the ticket word for word, or the change is refused.

## The one setting the test cannot see the answer

At `implement`, the cases agent starts beside the implementer. It reads the ticket and never sees the code, so a wrong implementation does not make the cases wrong with it.

![The implementer and the cases agent both start from the ticket, with a wall between them; at build the cases run against the code in a real browser.](img/acceptance-roles.svg)

## Use cases are plain words in the ticket

A `feature` ticket carries a `## Use cases` section: what a person does on a page and what they see. No selectors, no assertions, and no `given:` lines: the cases agent writes those. [Tickets](tickets.md) says how.

## A case, walked through

The agent writes each use case as plain sentences in `tickets/<n>/cases.md`: only `given:` keeps its word, and a [seed](seeds.md) makes that data. Lingtai translates every sentence to one of four kinds of step in `cases.steps.json`: make data, act, check a value, or have a model look at a screenshot.

![A use case in LocalLibrary's ticket becomes plain sentences, translated to four kinds of step: given, do, check and look.](img/acceptance-sentence.svg)

Write a date far from today, fixed: never today's or a relative one. The Express ticket said *last month* and *next week*; its case says 2020 and 2099, so it stays true.

<!-- site: project -->

**Express**

The use case: *with two copies on loan, one due back next week and one due last month, the copy list shows the overdue one first, in red, saying Overdue.*

```markdown
## UC1: An overdue copy is first, red, and says Overdue
- given: bookinstance —— a copy of the book Foundation by Isaac Asimov with imprint Upcoming Copy, status Loaned, due back 2099-12-31, which is far in the future.
- given: bookinstance —— a copy of the book Foundation by Isaac Asimov with imprint Overdue Copy, status Loaned, due back 2020-01-15, which is long past.
- Open /catalog/bookinstances.
- Check that the first line of the copy list contains "Overdue Copy".
- Check that the first line of the copy list says "Overdue".
- Look at the first line of the copy list: is it red?
- Look at the line of the copy list containing "Upcoming Copy": is it not red?
- Check that the line of the copy list containing "Upcoming Copy" does not say "Overdue".
```

**Django**

The use case: *a book with three copies, two available and one on loan, says how many are available on its page.*

```markdown
## UC1: A book with some copies available says how many
- given: bookinstance —— a copy of the book Foundation by Isaac Asimov (genre Science Fiction), imprint "Gnome Press 1951", status Available.
- given: bookinstance —— a second copy of Foundation by Isaac Asimov (genre Science Fiction), imprint "Panther 1960", status Available.
- given: bookinstance —— a third copy of Foundation by Isaac Asimov (genre Science Fiction), imprint "Bantam 1991", status On loan, due back 2027-02-01.
- Open /.
- Click the link to the list of all books.
- Click the title "Foundation" in the list of books.
- Check that the page says "2 of 3 copies available".
- Check that the page does not say "Next one back".
- Look at the page: is the line "2 of 3 copies available" above the heading "Copies" and the list of copies?
```

<!-- /site: project -->

At `build` Lingtai starts the application and runs every line in a real browser. All green, and the change moves on.

## When a case is red

A red is `acceptance-red`. A judge declared in the recipe gives each failed line one cause:

- `code`: the implementer fixes it.
- `cases`: the cases agent changes the line.
- `tooling`: no agent, and the attempt goes on. Nothing is filed. The task page and the PR say which line was not checked and whose fault it is: for a seed, *line N was not checked: the project's seed `<name>` failed: "<quote>"*, for you to repair; for a translation or runner fault, *line N was not checked. This is a fault in Lingtai, not in your code: "<quote>"*, with a **Report it to Lingtai** link that opens Lingtai's bug form already filled in and sends nothing until you submit it. The line counts as blocked and the ticket lands.
- `flaky`: the cases run once more.

With no judge declared, both agents go round, as for any red. [One ticket, start to finish](tutorial/index.md) walks a real one.

## spec and brief

| | `spec` | `brief` |
|---|---|---|
| Which tickets | a `feature` ticket with use cases | a `bug` ticket, or one with no use cases |
| Still red after the fix rounds | refused: it does not land | lands anyway, and the PR says *acceptance not passed* |

A label you put on the ticket wins over this rule.

An environment that will not start, or a missing Chromium, is not red: it goes to a person and buys no round.

## Running it outside a pass

`lingtai verify run <cases.md>` runs a file without a pass, and exits 1 when a case is red. It writes Allure results, a screenshot per step and a `trace.zip`.

- `--env <name>` starts the recipe's environment and runs each `given:` line's seed, as a pass does.
- `--base <url>` takes an app you started: a `given:` line fails there and names `--env`.

## Turning it on

Three recipe lines; setup writes none of them:

```yaml
steps:
  implement:
    - name: cases
      acceptance: claude-code
  build:
    - name: acceptance
      verify: web
  proposed:
    - name: judge
      judge: claude-code
      when: acceptance-red
```

Once, for the browser, the environment and the seeds (a `seed write` per kind of data):

```sh
lingtai verify install
lingtai verify init
lingtai seed write "<a kind of data>"
```

`verify:` runs outside [the sandbox](safety.md), as every `run:` does, and `sandbox.required: true` does not refuse it: that setting promises only that no *agent* runs unsandboxed. Shapes: [`verify:`](plugins/verify.md), [`acceptance:`](plugins/acceptance.md). Cost: [Checks and spend](checks-and-spend.md).

## Next

How a `given:` line becomes real data: [Seeds](seeds.md).
