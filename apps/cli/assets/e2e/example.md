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
it, and fails on data that is already there. Each `given:` selects one set of params for its seed and makes one
record from it, so a case that needs two records from one seed (two orders to compare, say) names that seed in two
`given:` lines, each with its own params. Never name a seed twice with the same params, and never to make data that
is already there.

## What a seed does not give

A seed makes the data it describes and nothing else. It does not start a background service, and it does not make
what another process would derive from that data. A use case that needs anything beyond what its seed's description
states says so in its `given:`.

## Editing this file

This file is the example the acceptance agent follows when it writes cases for this project. Change it to match how
the project's cases should read; Lingtai never rewrites it once it exists.
