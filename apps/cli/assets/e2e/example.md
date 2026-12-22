# Example cases

Cases are a list of use cases. Each use case is a heading and its lines, run in order against the application the
project's verify environment starts.

    ## UC1: <what a person does and sees>
    - given: <seed> —— <one sentence: the state this case needs>
    - Open /path.
    - Open /path in a window 1857×900.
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
- Routes such as `/path` are placeholders. Take the real ones from the ticket, and invent none it does not name.

## Seeds

The seeds you may name in `given:` are the ones listed with this file, each with the name, description and params
its `SEED.md` gives; pick the one whose description states what the case needs. Name the seed for the lowest kind of
data the case needs (a case about one record names the seed that makes that record, not the one that makes
everything around it): that seed's `needs` run first. A seed is skipped only when its own check says its data
already exists with those params; one that makes data and has no such check runs again on every `given:` that names
it, and fails on data that is already there. Each `given:` runs its seed once with one set of params, and how many records that makes is what the seed's
description and params say: a `count` param or a seed that makes a pair makes several in one run. A case that needs a
number of records (exactly two orders, say) names a seed whose description says it makes that many, or sets its count,
in one `given:`; it names the same seed in a second `given:` only when the description says one run cannot make what
the case needs, and then the data of both runs is on the page, so what the case checks must count both. Never name a
seed twice with the same params, and never to make data that is already there.

## What a seed does not give

A seed makes the data it describes and nothing else. It does not start a background service, and it does not make
what another process would derive from that data. A use case that needs anything beyond what its seed's description
states says so in its `given:`.

## Editing this file

This file is the example the acceptance agent follows when it writes cases for this project. Change it to match how
the project's cases should read; Lingtai never rewrites it once it exists.
