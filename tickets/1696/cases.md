# 1696: every use case starts from clean data — reset between cases, a restart when there is none, clean after the last

UC1 and UC2 run against the `web` environment, two cases at a time, with the recipe's `verify.env.web` declaring `reset` (after `pnpm e2e:reset` exists). UC3 to UC13 need the verify machine run on a small scratch environment. Its `start` appends a line to a counter file on every start. The log and results lines are read from the run's `environment.log` and results directory. UC14 and UC15 read the schema, the suite and the pull request.

## UC1: a case that writes history leaves it for nobody
- given: prHistory { "project": "alpha", "closed": [1] }
- do: open /p/alpha/pr
- check: the number of PR cards on the page count = 1
- look: the card is muted, its pill says *closed*, and it says its tickets are back in the draft

## UC2: the next case does not see the first case's project
- given: project { "project": "beta" }
- do: open /p/beta/pr
- check: the number of PR cards on the page count = 0
- do: open /
- check: the names of the projects listed contains "beta"
- check: the names of the projects listed contains "alpha" = "no"
- look: the page shows an empty board for `beta`, with no trace of a closed PR

## UC3: the reset reaches the board without restarting it
- do: run `lingtai verify run --env web` on UC1 and UC2 of this script and read `environment.log`
- check: the number of times the log says `start` ran count = 1
- check: the number of times the log says `reset` ran count = 1
- check: the number of times the log says `setup` ran count = 1
- check: the log says `reset` ran before UC2's seed and not before UC1's = "yes"
- check: the verdict of UC1 and the verdict of UC2 are both green = "yes"
- look: the second case's page was opened in the same board process as the first (same address and port in both cases' evidence)

## UC4: `pnpm e2e:reset` returns the home to what `e2e:init` left
- do: run `pnpm e2e:init`, seed `prHistory` for project `alpha` with PR 1 closed, then run `pnpm e2e:reset`
- check: the exit code of `pnpm e2e:reset` = "0"
- check: the number of events in the SQLite log under `LINGTAI_HOME` count = 0
- check: the number of project directories under `LINGTAI_HOME` that hold a `recipe.yml` count = 0
- do: open /p/alpha/pr in the board that was running before the reset
- check: the number of PR cards on the page count = 0
- look: the board shows the emptied log without having been restarted; if it keeps showing `alpha`, the board holds the old database open and the recipe must not declare `reset`

## UC5: with no `reset`, the environment is stopped and started again between cases
- do: run a two-case script on an environment that declares `setup` and `start` and no `reset`, whose `start` appends a line to a counter file and prints its base
- check: the number of lines in the counter file count = 2
- check: the base the second case was handed differs from the base the first case was handed = "yes"
- check: the `{run:dir}` of the first environment still exists after the second case started = "no"
- check: the number of times `setup` ran count = 2
- check: the number of times `reset` ran count = 0

## UC6: the evidence of the first case survives its environment's removal
- do: run the same two-case script and list the results directory afterwards
- check: the number of `allure-results/` files for the first case is more than zero = "yes"
- check: the number of `allure-results/` files for the second case is more than zero = "yes"
- check: no `allure-results/` path lies under either `{run:dir}` = "yes"

## UC7: a failed `reset` falls back to a restart, and says so
- do: run a three-case script on an environment whose `reset` exits 3 and whose `start` appends a line to a counter file
- check: `environment.log` contains "reset failed (exit 3); restarting the environment"
- check: the number of lines in the counter file count = 3
- check: the number of cases with a verdict count = 3
- check: the second case ran against a base that differs from the first's = "yes"

## UC8: a restart that fails is an environment failure and keeps the finished cases
- do: run a two-case script on an environment with no `reset`, whose `start` succeeds the first time and exits 1 the second time
- check: the verdict of the first case = "green"
- check: the first case's `allure-results/` files are still in the results directory = "yes"
- check: the run's outcome is an environment failure = "yes"
- check: the second case has no verdict of its own = "yes"

## UC9: only the first case is spared, and one case needs neither
- do: run a one-case script on an environment that declares `reset` and `clean`
- check: the number of times `reset` ran count = 0
- check: the number of times `start` ran count = 1
- check: the number of times `clean` ran count = 1
- do: run a two-case script on the same environment
- check: the number of times `reset` ran count = 1
- check: the first line of `environment.log` that names `reset` comes after the first case's end = "yes"

## UC10: `clean` runs once after the stop, on every way a run ends
- do: run an environment declaring `clean` (which appends a line to a marker file and records whether `start` is still alive) through a green script, a red script, a script whose second `start` fails, and a script interrupted with SIGINT
- check: the number of lines in the marker file after each of the four runs count = 1
- check: `start` was already stopped when `clean` ran, in each of the four runs = "yes"
- check: the verdicts are green, red, an environment failure and interrupted, as each run was made to end = "yes"

## UC11: a `clean` that fails or hangs changes no verdict
- do: run a green script on an environment whose `clean` exits 1, then another whose `clean` sleeps longer than the environment's `timeout`
- check: the verdict of the run in both cases = "green"
- check: `environment.log` contains the failure of `clean` in the first run = "yes"
- check: `environment.log` says `clean` timed out in the second run = "yes"
- check: the second run ended within about the `timeout` after the stop = "yes"

## UC12: after a SIGKILL nothing is replayed
- do: start a run on an environment declaring `clean`, kill the verify process with SIGKILL, then run `lingtai verify` for the same ticket again
- check: the marker file `clean` writes has no line from the killed run = "yes"
- check: the processes recorded by the killed run (`start`, `reset`, `clean`) are gone after the next run began = "yes"
- check: the killed run's `{run:dir}` no longer exists = "yes"
- check: the new run's verdicts and the new `{run:dir}` are its own = "yes"

## UC13: the new placeholders reach `reset` and `clean`
- do: run a two-case script on an environment whose `reset` and `clean` each write `{run:dir}` and `{port:<name>}` into a file
- check: the `{run:dir}` written by `reset` is an existing absolute path under the run's directory = "yes"
- check: the port written by `reset` equals the port the application listens on = "yes"
- check: the text `{run:dir}` and `{port:` occur in neither file = "yes"
- check: `clean` was handed the same `{run:dir}` as the last environment = "yes"

## UC14: the schema and the suite
- do: read `packages/recipe/src/verify-block.ts` and a recipe whose environment declares `reset: pnpm e2e:reset` and `clean: rm -rf /tmp/x`
- check: the recipe resolves without a refusal = "yes"
- check: a recipe with `reset: 5` is refused naming `reset` = "yes"
- do: run `pnpm typecheck`
- check: the exit code = "0"
- do: run `HOME=/nonexistent pnpm test`
- check: the exit code = "0"
- check: a unit test counts the starts of a fake environment with a `reset` across three cases and finds exactly one = "yes"

## UC15: the pull request says what is left to the operator
- do: read the body of the pull request that lands this change
- check: the body says whether the board saw the emptied log without a restart = "yes"
- check: the body says `reset:` is not yet in the conducting recipe = "yes"
- check: the body does not carry the unrelated work of other tickets = "yes"
