# Example script

A script is a list of use cases. Each use case is a heading and its lines, run in order against the board
started by the `web` environment (`doc/reference.md`, *where a script runs*).

    ## UC1: <what a person does and sees>
    - given: <seed> —— <one sentence: the state this case needs>
    - do: open /p/demo/pr
    - check: <something read off the page> = "<value>"
    - look: <something only an eye can judge>

- `given:` names a seed, a directory under `verify.seeds`, and says in a sentence the state this case needs; the
  seed runs before the page is opened.
- `do:` acts on the page. `check:` reads a value off it. `look:` is judged by eye.

## Seeds

Each seed makes a history through the functions the conductor calls, never by appending events. Seeds are not
idempotent: give each use case its own project.

- `project` — a registered team project with no PRs.
- `pr-history` — PRs that ended, numbered as the sentence says, each opened on the host first. A closed PR's
  tickets are back in the draft.

## What a seed does not give

- **No ticket pages.** A landed ticket's stream holds only its landing, and the draft lists it as `#<issue>`.
  A script that needs a ticket's lifecycle needs a new seed.
- **No daemon.** Projections stand still, so a page that reads `task_view` will not see a seed. The PR page
  folds streams directly. A use case that needs the daemon says so in its `given:`.
