# Example cases

Cases are a list of use cases. Each use case is a heading and its lines, run in order against the application the
project's verify environment starts.

    ## UC1: <what a person does and sees>
    - given: <seed> —— <one sentence: the state this case needs>
    - do: open /path
    - do: open /path at 1857×900
    - check: <something read off the page> = "<value>"
    - look: <something only an eye can judge>

- `given:` names a seed, a directory under the recipe's `verify.seeds`, and says in a sentence the state this case
  needs; the seed and the seeds it `needs` run before the page is opened.
- `do:` acts on the page. `check:` reads a value off it. `look:` is judged by eye.
- `do: open /path at <W>×<H>` (or `at <W>`, height 720) opens the page in a window of that size, by code; use it when
  the ticket is about a window narrower or wider than 1280, and the size holds until the next `open` that names one.
  Every use case starts at 1280×720.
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
