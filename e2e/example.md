# Example cases

Cases are a list of use cases. Each use case is a heading and its lines, run in order against the board
started by the `web` environment (`doc/reference.md`, _where cases run_).

    ## UC1: <what a person does and sees>
    - given: <seed> —— <one sentence: the state this case needs>
    - Open /p/demo/pr.
    - Open /p/demo/pr in a window 1857×900.
    - Click <an element> and type <text> into <a field>.
    - Check that <an element named by its label or heading> says "<value>".
    - Check that <a list> has 0 rows.
    - Check that the page says "<a heading>".
    - Check that the page does not say "<words>".
    - Look at <something only an eye can judge>: is it muted, aligned, readable?

Every step is one plain sentence in a `- ` list item; write it as a person would say it, complete enough that nobody
has to guess. Only `given:` keeps its word, and a sentence may start with a hint word (`check:`, `look:`, `do:`) when
that makes it plainer.

- `given:` names a seed, a directory under the recipe's `verify.seeds`, and says in a sentence the state this case
  needs; the seed and the seeds it `needs` run before the page is opened.
- Lingtai translates each sentence once, when the cases are written, into the step the runner runs: an action on the
  page, a value read off it and compared by code, or a question about the screen answered from a screenshot. Say what
  the page should show or not show; do not say how to read it, and do not write `yes`/`no` as the expected value.
- Write each check by these rules: name the thing being read (an element by its label or heading, quoted), and count a
  group of things; "the page" only contains or does not contain a text; say that there are none as a count of 0; put a
  negative after a positive sentence about the same page, after the last open; one thing per sentence; copy an
  expected value word for word from the ticket, never paraphrase it.
- A sentence about something off the page (an email, a command line, a file) cannot be run and is refused.
- A use case may be made only of sentences about how the page looks: it walks the flow and leaves a screenshot for
  each step.
- A window size in a sentence ("in a window 1857×900", each side 200–7680) is set by code and holds until the next
  one; every use case starts at 1280×720.
- Routes such as `/p/demo/pr` are placeholders. Take the real ones from the ticket, and invent none it does not name.

## Seeds

The seeds you may name in `given:` are the ones listed with this file, each with the name, description and params
its `SEED.md` gives; pick the one whose description states what the case needs. Name the seed for the lowest kind of data the case
needs (a case about an attempt names `attempt`, not `project`): that seed's `needs` run first, and each seed is
skipped when its data already exists with those params, so a second `given:` naming the same project does not
make it again.

## What a seed does not give

- **No daemon.** Projections stand still, so a page that reads `task_view` will not see a seed. The PR page
  folds streams directly. A use case that needs the daemon says so in its `given:`.
