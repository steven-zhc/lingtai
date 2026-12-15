# Acceptance

*The agent that wrote the code says it is done. Who says it is right?*

An agent's change can pass every test and still miss what the ticket asked. It wrote those tests itself, so they check what it built, not what was asked. It is a student setting and marking their own exam: the score proves nothing.

Lingtai's acceptance holds one standard: the ticket.

## The ticket decides

When a case goes red, either the code is wrong or the case is. If whoever writes the code may also change the cases, there is always a way to turn red into green.

The implementer may not edit the cases. If it thinks a step is wrong, all it can do is mark the step `Disputed` and send it to the cases agent. The cases agent may keep the step or change it, but a line it changes must quote the ticket word for word; a quote that does not match is refused.

The spec comes only from the ticket. The code never rewrites it.

## The one setting the test cannot see the answer

At `implement`, the cases agent starts beside the implementer. It reads the ticket and never sees the code. It turns each use case into steps that can run, in `tickets/<n>/cases.md`. The expected values are derived from the ticket, so a wrong implementation does not make the cases wrong with it.

![The implementer and the cases agent both start from the ticket, with a wall between them; at build the cases run against the code in a real browser.](img/acceptance-roles.svg)

## Use cases are plain words in the ticket

A `feature` ticket carries a `## Use cases` section: what a person does on a page and what they see, such as *a sold-out book sits last on the shelf, and its sold out badge is grey, not red*. No selectors, no assertions, and no `given:`, `do:`, `check:` or `look:` lines: deriving those is the cases agent's job. [Tickets](tickets.md) says how to write them.

## A case, walked through

From that use case, the cases agent writes:

```markdown
## UC1: a sold-out book sits last on the shelf, with a muted badge
- given: book —— store "corner", "Dune" in stock and "Emma" sold out
- do: open /shelf
- check: the title of the last book on the shelf = "Emma"
- check: the badge on Emma's card = "sold out"
- look: Emma's card is told apart from Dune's at a glance by a muted "sold out" badge
```

A case is one heading and one line per step:

- `given:` says in a sentence what data the page needs, and a [seed](seeds.md) makes it.
- `do:` acts on the page: open it, click, type.
- `check:` asserts a value; a wrong one is red.
- `look:` has a model read the screenshot and say whether the page reads right. It is reported as an observation and never fails the case.

![A use case in the ticket becomes four kinds of line in cases.md: given, do, check and look.](img/acceptance-sentence.svg)

At `build` Lingtai starts the application and runs every step in a real browser. All green, and the change moves on. A red buys a fix round, and the fixer's brief quotes the failed step. Before it refuses, the red is run once more in a fresh environment.

## spec and brief

| | `spec` | `brief` |
|---|---|---|
| Which tickets | a `feature` ticket with use cases | a `bug` ticket, or one with no use cases |
| Still red after the fix rounds | refused: it does not land | lands anyway, and the PR says *acceptance not passed* |

A label you put on the ticket wins over this rule.

An environment that will not start, or a missing Chromium, is not red: it goes to a person and buys no round. A pause or the day's ceiling mid-run judges nothing, and the ticket goes back to the queue.

## Running it outside a pass

`lingtai verify run <cases.md>` runs a file without a pass. Give it `--base <url>` for an app you started, or `--env <name>` to start the recipe's environment. It writes Allure results, a screenshot per step and a `trace.zip`.

By hand no seed is declared, so a `given:` line is broken and `check: style` steps are skipped. Reach the state with `lingtai seed run "<sentence>"` first, then run cases that carry no `given:`.

## Turning it on

Three pieces, all in the recipe:

- write `verify: web` as the last action at `build:`, after the `run:` checks, so a red unit test saves the cases' cost;
- write `acceptance: claude-code` beside the `agent:` at `implement:`;
- declare an environment named `web` under `verify.environments`: how to set it up, start it and tell it is ready.

`lingtai verify init` drafts the environment and writes it only on your yes, keeping a backup. `lingtai verify install` fetches Chromium ahead of time. The shapes are in [`verify:`](plugins/verify.md) and [`acceptance:`](plugins/acceptance.md).

`verify:` runs outside [the sandbox](safety.md), so a recipe with `sandbox.required: true` that names it is refused. Evidence and cost are in [Checks and spend](checks-and-spend.md).

## Next

How a `given:` line becomes real data: [Seeds](seeds.md).
