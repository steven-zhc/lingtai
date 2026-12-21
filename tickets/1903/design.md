# #1903 — the shape

## The constraint that decides the shape: 120 lines, checked by a test

`packages/recipe/unit/plugin-pages.test.ts` reads the budget from `_template.md`, which says *"**no page over 120 lines**"*. The test fails any page that goes over (`expect(lines, …).toBeLessThanOrEqual(limit)`). The same file also checks two other things:
- The page has the template's `##` sections, in the template's order.
- A `| **Does** |` row appears before the first `##`.

The current page is already exactly 120 lines. The ticket adds blocked lines, the verification-path skip, evidence, `acceptance-red`, the `verify.cases` refusal and the flaky distinction. So this is a rewrite that cuts. Appending to the current page will fail `pnpm test`. The template's cutting rule is *"say it once"*. Here is where each fact goes, and where the space comes from.

- **TL;DR table.**
  - *Refuses*: an environment name the recipe does not declare, any step but `build`, and `verify.cases`.
  - *Watch out*: a broken environment goes to a person and buys no round, and a red is judged per line only where a judge is declared.
  - Remove `sandbox.required` from this row entirely.
- **Lede.** One paragraph that names the failure the plugin prevents: a change that builds and passes its tests but does not do what the use cases say.
- **What it does.** This holds everything new, one or two sentences each:
  - **Where the cases come from.** `<ticket folder>/cases.md` plus `cases.steps.json`. Cite `verify-action.ts:14` and `packages/verify/src/translation.ts:20`.
  - **Who decides.** A model finds the element; code compares the value. Quote `recipe.ts:1552-1553`: *"A model only finds each step's element and code compares the value"*.
  - **What a red does.** A red is `acceptance-red`. Where a judge is declared it rules each line; where none is, the red is treated as `red` (`respond.ts:975-976`). Link [`judge.md`](judge.md) for the four causes and do not list them here.
  - **Blocked lines.** A `tooling` line counts as neither passed nor failed, the ticket lands, and the PR says *"acceptance passed with lines blocked by tooling"* (`pr-description.ts:87`). The seed is filed as a held `bug` (`tooling-filing.ts:17`).
  - **Seeds.** Keep the `given:` paragraph, cut to about four lines. Its last sentence becomes: a seed that does not take is a red line, which a judge may rule `tooling`. Keep *"a `given:` shell is sandboxed regardless"*. It is still true: `packages/sandbox/src/seed-shell.ts` runs each command under srt.
  - **Flaky.** Two sentences for the two separate mechanisms: the rerun in `flaky-port.ts:49` and the judge's `flaky` cause (`rerun-cases`, `proposed-route.ts:108`).
  - **Evidence.** `runs/<project>/<runId>/verify/`, kept thirty days. The code for this is `VERIFY_KEEP_MS` (`packages/domain/src/verify-files.ts:7`) and reconcile's removal (`packages/daemon/src/reconcile.ts:1076`). Cite those, not the ADR.
  - **Environment failure, spend, the day's lock.** Keep as they are, but tighten.
- **Where it may be declared.** `build` only, after the `run:` checks. Then one sentence on the host: `setup`, `start` and `reset` are the project's own code and run outside the sandbox, the way a `run:` does. Quote `recipe.ts:1559`: *"`sandbox.required: true` promises only that no *agent* runs unsandboxed"*. After that come the outcome sentences:
  - **No cases on a `brief` ticket** passes with the agent's reason.
  - **Unparseable cases** are red.
  - **A `brief` ticket still red after its rounds** lands with *acceptance not passed*. Cite `respond.ts:922` and route `land-not-passed` (`attempt-next.ts:150`), not `verify-action.ts:231-242`.
  - **The verification-path skip** (next section).

## The verification-path skip: say whose files those are

`VERIFICATION_PATH` (`packages/actions/src/verification-path.ts:20`) is a list of **Lingtai's own** runner files: `packages/verify/**`, `apps/cli/src/verify*.ts`, `packages/actions/src/verify-action.ts` and so on. It is *"a constant of the daemon, never read from the worktree"* (`:9`). A reader of a plugin page manages some other project. So the sentence on the page must make clear that this skip is about a change to Lingtai's acceptance runner, not something their own diff will hit.

Write it like this: *a change to the acceptance runner itself passes with "acceptance skipped: this change is the verification path" (`pr-description.ts:89`), because the running daemon's older copy would be judging the new one; its unit tests are the check*. Then add a clause that, in any other repository, this applies only to a diff touching those same paths.

Do not describe it as configurable. It is not.

## No ADR numbers, no ticket numbers

The template says *"No ADR numbers, no ticket numbers, no history"*. Today's page breaks that in five places (`0132 §7`, `0108 §17`, and so on).

- Its link `../decisions-archive/0108-a-refusal-buys-a-round.md` points to the wrong directory: 0108 is in `doc/decisions/`.
- The same test file has a check, *"a page does not cite a superseded section as current"*, that applies to any ADR section a page cites.

Cite `file.ts:line` and no ADRs. That follows the template, removes the dead link and keeps the superseded-citation check out of play. Write *"#1891 lands"* and the other ticket numbers nowhere on the page.

## Examples: three blocks, all `npm`/`python`

The template asks for *"at least three, and every one of them real"*, and the ticket names two environments. Use three blocks:

1. **The `build:` declaration** from the LocalLibrary recipe: `acceptance-zh.md:466-471`, with `run: npm test` then `verify: web`. This replaces today's `run: pnpm test`.
2. **Express `verify.environments.web`**: `setup: npm ci`, `start: npm run demo`, `env: { PORT: "{port:web}" }`, `ready` at `/catalog`, and **no `reset`**. Add one comment line saying why: the in-memory MongoDB that `demo.js` starts empties when it restarts.
   - Sources: `acceptance-zh.md:394` (*"`PORT={port:web}`、`MONGOMS_DOWNLOAD_DIR`、`npm run demo`，不要 reset"*) and `:405`.
   - Include `MONGOMS_DOWNLOAD_DIR` only if you can give it a real value.
3. **Django `verify.environments.web`**:
   - `setup` creates the venv and installs requirements.
   - `start` runs `migrate`, then `runserver 127.0.0.1:{port:web}`.
   - `ready` at `/catalog/`.
   - `reset: .venv/bin/python manage.py flush --no-input`.
   - The database is at `{run:dir}/db.sqlite3` through `DATABASE_URL`.
   - Sources: `acceptance-zh.md:74`, `:83-84`.

Check each key name against the schema in `packages/recipe/src/verify-block.ts` before writing it (`runs-on`, `ports`, `env`, `ready`). The milestone doc gives prose, not a full YAML block, and a key that does not resolve is the *"thing a person will paste and then debug"* that the template forbids. Put the source on a comment line under each block.

## What it refuses: two quoted refusals

- **The environment name**, from `recipe.ts:3702-3705`. The quoted refusal stays as it is today: *steps.build's "acceptance" names `verify: staging` — but the recipe declares only `web` under `verify.environments`*.
- **`verify.cases`**, from `retiredVerifyCases`, `resolve.ts:635-636`. Quote it word for word, including its trailing `(0132 §1)`: the template says quote the schema's own words, and this is that text, not a citation the page makes. After the quote, link the upgrade page `../upgrading-to-0.17.md` (from #1900; check the filename).

Delete the `sandbox.required` refusal. There is no such refusal any more.

## Related

Keep `run`, `acceptance`, `judge` and `index`. The `judge` line now reads: it rules each red line as the code's, the cases', the tooling's or a flake.

## Edges

- **Restart, concurrency, the log.** Nothing changes in the code. Restart is covered by the sentence about appending `RunSpent` per call and the process group a restart kills, which is kept. Concurrency is the day's lock. Nothing else is needed.
- **A failed diff read.** On the verification-path skip it *"runs the cases as before, never a skip"* (`verify-action.ts:235`). For the flaky rerun it is red. Both fit in a clause and are worth saying, because they go opposite ways.
- **The Chinese page.** `doc/zh/plugins/verify.md` does not exist, so nothing to update.
- **Cost to later changes.** The only coupling is the line budget. Leave a few lines of headroom rather than landing at exactly 120. The next fact added to this page should not force a rewrite.

## Checks

This change is docs only. `pnpm test` covers what can go wrong: `plugin-pages.test.ts` checks the sections, the budget and the TL;DR. Run `pnpm fmt:check` too, because oxfmt formats markdown tables. Nothing here needs `pnpm test:integration`.
