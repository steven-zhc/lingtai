# 1709: `runtime.concurrency` is how many attempts run at once, with or without a daily ceiling

Every use case runs against a checkout with this change built, and a throwaway `LINGTAI_HOME` whose `lingtai/recipe.yml` says `runtime.concurrency: 2`. No use case needs a seed or the board: the numbers this ticket changes appear in the CLI (`lingtai status`, the setup card, `lingtai add`), in the conductor's output, in the code and in the docs. UC1 to UC5 each state the ceiling in `config.yml` before reading anything.

## UC1: with no daily ceiling, `lingtai status` shows the recipe's number
- do: in `config.yml`, leave `limits.day_usd` unset
- do: run `lingtai status`
- check: the value on the "at once" row = "2"
- check: the output contains "no daily ceiling is set, so one attempt runs in all" count = 0
- check: the output contains "ignored" count = 0
- look: the row reads as a plain number, with no dash, clause or explanation after it

## UC2: with a daily ceiling set, `lingtai status` still shows the recipe's number
- do: in `config.yml`, set `limits.day_usd` to 50
- do: run `lingtai status`
- check: the value on the "at once" row = "2"
- check: the ceiling row shows the 50 that was set = "yes"

## UC3: a ceiling that cannot be read stays unknown on the page and no longer changes the number
- do: make `config.yml` unreadable (a `limits.day_usd` that is not a number, or a file the process may not read)
- do: run `lingtai status`
- check: the value on the "at once" row = "2"
- check: the ceiling row says the ceiling is unknown = "yes"
- look: "unknown" appears only beside the ceiling, never beside the at-once number

## UC4: the setup card and `lingtai add` show the plain number
- do: with `limits.day_usd` unset, open the setup card for the project
- check: the number it shows for attempts at once = "2"
- check: the card contains "no daily ceiling is set" beside that number count = 0
- do: run `lingtai add` for a repository whose recipe says `runtime.concurrency: 2`, as far as the rows it prints
- check: the number its at-once row shows = "2"
- check: its output contains "no daily ceiling is set, so one attempt runs in all" count = 0

## UC5: the conductor runs two attempts together with no ceiling and prints no "is ignored"
- do: with `limits.day_usd` unset and two unheld tickets queued, run one conductor pass and read its output
- check: the output contains "is ignored" count = 0
- check: the output contains "runtime.concurrency" followed by "is ignored" count = 0
- check: the number of attempts running at the same moment = "2"
- do: stop the daemon, then start it again on the new code and read `lingtai status`
- check: the value on the "at once" row = "2"

## UC6: the daily ceiling still stops the taking of new work when it is reached
- do: in `config.yml`, set `limits.day_usd` to a figure the day's spend has already reached, with `runtime.concurrency: 2` and a ticket queued
- do: run one conductor pass and read its output and `lingtai status`
- check: the number of new attempts started = "0"
- check: the value on the "at once" row = "2"
- look: the banner or status line says the day's ceiling is what stopped the work, not the concurrency

## UC7: no code produces a `no-ceiling` clamp, and the one rule is tested
- do: search `packages/` and `apps/` for `NO_CEILING_REASON`, `no-ceiling` and "is ignored"
- check: the number of matches in source files count = 0
- do: read the unit test of `attemptsAtOnce` in `packages/recipe`
- check: the test cases cover the ceiling being set, unset and unreadable = "yes"
- check: each of the three asserts the recipe's `runtime.concurrency` = "yes"
- check: one test asserts no result carries a `clamped` value of `no-ceiling` = "yes"
- do: read the two call sites in the conductor and the readers in `status.ts`, `setup-card.ts`, `first-project.ts` and `add-github.ts`
- check: the number of places that decide the at-once number other than `attemptsAtOnce` count = 0

## UC8: no document says concurrency needs a ceiling
- do: read `config.example.yml` beside `limits.day_usd`
- check: it contains a sentence that concurrency is ignored or one attempt without a ceiling count = 0
- do: search `doc/` and `README` files for `day_usd` within three lines of `concurrency`
- check: the number of passages that tie `runtime.concurrency` to the ceiling count = 0
- do: read the comment above `runtime.concurrency` in `~/.lingtai/lingtai/recipe.yml`
- check: the comment contains "no daily ceiling" count = 0
- look: the docs say the ceiling bounds a day's spend and that, with none set, spend grows with the slots

## UC9: the suite is green
- do: run `pnpm typecheck`
- check: the exit code = 0
- do: run `HOME=/nonexistent pnpm test`
- check: the exit code = 0
