# evals

An eval answers one question: **should this prompt, with this model, be adopted?** It runs the
prompt through production's own code on cases a person settled, and grades the answers.

Read before you work here:

- [README.md](README.md): running an eval, every flag, reading a report, where results are kept.
- [grading.md](grading.md): adding or changing a case or a grader.
- [ADR 0133](../doc/decisions/0133-a-prompt-is-measured-by-evals.md): adding a new eval, or changing how one works.

## Commands and decisions

| Command | Who runs it |
|---|---|
| `pnpm evals --list` | You, freely. It calls no model and opens no browser: what each eval measures, the run in use, and whether the prompt or model is different since |
| `pnpm evals --dry`, `pnpm evals --dry layout/align` | You, freely. It calls no model |
| `pnpm evals layout --against <run>` | You, freely. It compares saved results |
| `pnpm evals layout --adopt none` | You, when your change turned `unit/live.test.ts` red. It marks the current prompt unmeasured and makes a commit; say so in the PR |
| `pnpm evals layout/align`, `pnpm evals layout/align/<case>` | Costs money: a person asks for it first |
| `pnpm evals layout --full` | Costs money, up to $5: a person asks for it first |
| `pnpm evals layout --adopt [<run>]` | A person decides, after reading the report |

`--full` and `--adopt` need committed code. `--adopt` makes a commit of its own.

## After a change

| You changed | Do |
|---|---|
| A case or its page | `pnpm evals --dry <eval>/<scenario>`: every case comes out right, or the case is wrong |
| How a grader grades | Raise its `version`, then `--dry` and `pnpm test` |
| A measured prompt, its answer form or its model | `--dry` and `pnpm test`, then tell the person that the version in use is unmeasured |
| Any code here | `pnpm typecheck` and `pnpm test` |

## Rules that no check catches

- **A person settles `expected`.** Work it out from the page, never from what a model answered.
- **Leave held-out cases out of prompt work.** Tune on the ordinary cases. A held-out case that led
  to a change of the prompt becomes an ordinary one: set `"heldOut": false`.
- **Fix the prompt, not the case**, when a model gets a right case wrong.
- **Made-up data, or a public page whose licence allows changing and publishing it**, with its source, its
  changes and its licence in the file. Real board pages hold real tickets and spend: they stay out, as do
  personal details and pages of ordinary web sites. A large made-up `page.html` is the output of
  [`pages/make.ts`](pages/make.ts), unchanged: for a different one, add a page there.
- **Import the prompt from production**, never copy its text here.
