# Example cases

Cases are a list of use cases. Each use case is a heading and its lines, run in order against the board
started by the `web` environment (`doc/reference.md`, _where cases run_).

    ## UC1: <what a person does and sees>
    - given: <seed> —— <one sentence: the state this case needs>
    - do: open /p/demo/pr
    - do: open /p/demo/pr at 1857×900
    - check: <something read off the page> = "<value>"
    - look: <something only an eye can judge>

- `given:` names a seed, a directory under `verify.seeds`, and says in a sentence the state this case needs; the
  seed and the seeds it `needs` run before the page is opened.
- `do:` acts on the page. `check:` reads a value off it. `look:` is judged by eye.
- `do: open /path at <W>×<H>` (or `at <W>`, height 720) opens the page in a window of that size, by code; use it when the
  ticket is about a window narrower or wider than 1280, and the size holds until the next `open` that names one. Every
  use case starts at 1280×720.

## Seeds

The seeds you may name in `given:` are the ones listed with this file, each with the name, description and params
its `SEED.md` gives; pick the one whose description states what the case needs. Name the seed for the lowest kind of data the case
needs (a case about an attempt names `attempt`, not `project`): that seed's `needs` run first, and each seed is
skipped when its data already exists with those params, so a second `given:` naming the same project does not
make it again.

## What a seed does not give

- **No daemon.** Projections stand still, so a page that reads `task_view` will not see a seed. The PR page
  folds streams directly. A use case that needs the daemon says so in its `given:`.
