The ticket doesn't leave any open question, so here is the design note.

# #1915 — shape

One file changes: `doc/recipe.md`. You may also add one assertion to `apps/site/unit/docs.test.ts`. Leave `doc/zh/recipe.md`, `doc/examples/lingtai-recipe.yml` and `doc/tutorial-more.md` alone. The Chinese page goes *behind* on its own: its frontmatter `blob:` no longer matches the English file (`apps/site/unit/translation.test.ts:33`, *"is behind with a stale blob"*).

## Where the recipe comes from (the ticket's line numbers have moved)

- **Steps and judge.** The ticket says `acceptance-zh.md:424-451`. Today the Express block is `doc/milestone/0.17.0/acceptance-zh.md:455-482`: `design:` at :455, `ticket: tickets/{{issue}}` after it, `acceptance: claude-code` at the end of `implement`, `verify: web` at :471, and the judge with `when: acceptance-red` at :481. Don't use the block at `:123-144`. It is a different project's block.
- **`verify.environments.web`.** Copy it word for word from `doc/plugins/verify.md:50-64`, comment line included: *"Express LocalLibrary. No reset: demo.js starts an in-memory MongoDB that empties when the app restarts."* That block has `runs-on: local`, `run: ai`, `ports.web: free`, `setup: npm ci`, `start: npm run demo`, `PORT: "{port:web}"` and `ready: …/catalog`. With this, three pages carry one block instead of two copies that can drift. Chapter 9 has no environments block of its own (`doc/acceptance.md:101-117`).
- **The `verify:` entry** is already identical in both sources: `- name: acceptance` / `verify: web` at `acceptance.md:110-112` and `acceptance-zh.md:470-471`. The word-for-word rule with #1905 is met by copying it as is.
- **The judge is the one thing that differs.** Chapter 9 writes `name: judge` with no model. The run wrote a long name and `model: claude-sonnet-5-5`. Use the run's entry: the ticket asks for the recipe the run used, and `model:` beside an action is what `checks-and-spend.md:26` teaches.
- **The rest of the excerpt** is what the run registered, per `acceptance-zh.md:389`:
  - `mode: team`, `branch.main: main`, `branch.personal: lingtai-base`, `source.tickets: db`;
  - `repo.remote` set to a local checkout path such as `~/src/express-locallibrary-tutorial`;
  - `prepared` running `npm ci`, `build` running `npm test`, then the `verify:` entry;
  - `implement`, `review` and `design` with `agent: claude-code`.
  - Drop `env.plantAt`. Chapter Garden had it and LocalLibrary doesn't.
  - Keep `proposed:` as just the judge. The *add a hold* section then shows how to add a `human:` beside it, and it still reads correctly.
- **The project name is `locallibrary`** (`acceptance-zh.md:389`, `~/.lingtai/locallibrary/recipe.yml`). It replaces `chapter-garden` at `:12`, `:139` and `:148-149`, including the path in the quoted doctor refusal. Change only the path in that refusal; the rest of the message stays the same.
- **`:45` has to change, not just its name.** *"the recipe `init` wrote in [Going further](tutorial-more.md)"* is no longer true, because the tutorial is still Chapter Garden (`tutorial-more.md:8`). Introduce the excerpt as the recipe of MDN's Express LocalLibrary (link the MDN repository) as it ran for 0.17.0's acceptance. Don't link the milestone file: it is in Chinese and internal.

## Nine steps and a router

`:26` becomes nine steps in order and `proposed` as the router beside them, following ADR 0103 §1 (`doc/decisions/0103-a-pass-is-ten-fixed-steps.md:27-30`): *"nine steps on the line … `proposed` is the router: not a step on the line but where the line is left."* Use `doc/plugins/index.md:3`'s phrasing, *"nine steps and a router"*, so the two pages say it the same way.

The defaults table at `:90-98` says *"the other six | nothing runs"*. That counted ten steps, so it is wrong once `proposed` stops being a step. Make the row the other five steps (`prepared`, `design`, `build`, `review`, `end`), and add `proposed` as its own row. Its wording must not promise more than `:107-109` already says about `human:`.

## The three keys, and a reader on 0.16

Add the three keys as rows in the *"What a choice becomes"* table (`:29-37`):

- *keep the design* → `ticket:` → `design`
- *write the acceptance cases* → `acceptance:` → `implement`
- *check them* → `verify:`, last → `build`
- *judge a red* → `judge:` with `when: acceptance-red` → `proposed`

Each row says the key is optional. Then one sentence linking `acceptance.md` for how the keys work and `upgrading-to-0.17.md` for what changed.

**Don't say a 0.16 recipe works unchanged.** 0.17 refuses `file:` by name (`upgrading-to-0.17.md:104-106`: *"0.17 refuses it by name at every step"*). The sentence has to say the new keys are optional and `file:` is not; link `upgrading-to-0.17.md#3-change-file-to-ticket`.

## The appendix

Delete everything from `## Appendix: Lingtai's own recipe` (`:184`) to the end of the file. Put one sentence in *Every other key* (`:180-182`) linking `examples/lingtai-recipe.yml`. Use the same relative target as `checks-and-spend.md:28`, `[`examples/lingtai-recipe.yml`](examples/lingtai-recipe.yml)`, and present it as Lingtai's own recipe, not a template (the ticket's *Watch out*).

With the appendix gone, nothing on the page talks about the sandbox for commands. If you do add a sentence about where `run:` and `verify:` run, use `acceptance.md:127`'s wording (*"runs outside the sandbox, as every `run:` does"*). Don't write new wording.

Keep `### Using your own repository?` and don't add `<details>` (`docs.test.ts:429-432`).

## Length, and pinning it

The site's count is `proseOf` (`apps/site/unit/docs.test.ts:125-130`), which leaves out code fences and `<!-- -->` comments. Nothing enforces a length on `recipe.md` today: the test at `:429-432` checks only the heading string and `<details>`. So "about 800" has no check. Add `expect(proseOf(body), 'the recipe chapter has become a manual').toBeLessThan(900)` to that test, the way `:420-421` caps `tutorial-more.md`. The page starts around 960 words before the new rows, so to land near 800 the cut has to come from prose that already exists. The obvious place is the edit-tracking paragraph at `:16-22`, which `safety.md` and the reference already cover.

This all checks at unit level (`pnpm test`, `pnpm lint`, `pnpm typecheck`). Nothing here depends on `pnpm test:integration`.

## Edges

- **Restart, concurrency, the log, retries, null values** don't apply. This is a document change and the test only reads a file.
- **Cost to later tickets:** the new length cap goes red whenever someone adds prose past 900 words. That's the point, as with #1061's cap on `tutorial-more.md`.
