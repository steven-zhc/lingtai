raw:

# Proposal: a part is for working, one full run is for passing

## 1. Problem, facts, assumptions, missing evidence

A developer needs a quick answer about one scenario. The owner needs a trusted answer about a whole ability. The command must say which of the two it gave.

**Facts.** I found nothing wrong in the parts of the packet this design rests on. I add:

- A second name is dropped (`apps/cli/src/evals/run.ts:98`), so `pnpm evals layout click` would pay for all ordinary layout cases.
- The false alarm limit applies to each run (`run.ts:280`). The ordinary and held-out runs could each have one and both say `passes`, though #1996 counts the limit over both.
- Any paid run overwrites the committed prompt snapshot with its first case's prompt (`run.ts:254`).
- A harness fault in a paid run ends it with no summary and no cost (`run.ts:261`).
- **The committed layout pages are tiny.** 16 of 20 give the model 4 snapshot lines or fewer; the largest gives 101. The trial's real pages had 125 to 613.
- I ran two free dry passes over the 20 cases. Each took 14 seconds, and all 20 prompts were identical both times.

**Assumption.** Prompts are also identical on another machine. If not, the error is a needless "run again", never a false pass.

**Missing.** Paid run time, and results above 613 lines. Evals append no events, so the log has no evidence.

Money is not the reason for parts: all of layout costs about $0.03. The reasons are time, focus, and keeping held-out cases unseen.

## 2. The design

- `pnpm evals act/click` runs a part: ordinary cases only, never a pass.
- `pnpm evals act --full` runs everything in one run. Only this can pass.
- `pnpm evals --dry` is free and says which abilities need a new full run.

**Q1. Levels.** Three are enough: `evals/<ability>/cases/<scenario>/<case>/`. A scenario is a folder, and a case is in one only. It is the kind of step, so code can refuse a case in the wrong folder: `layout/align`, `layout/space`, `act/click`, `act/fill`, `act/select`. Themes such as "two alike names" go in the case's name.
*Refused:* tags. They need a query language, and counts stop adding up.

**Q2. Held-out cases.** A part leaves them out and prints how many. A paid run that names one is refused; `--dry` accepts it, because labels must be checked. `--full` runs ordinary cases first and stops if they already fail, so held-out cases stay unseen. To work on a failed held-out case, make it ordinary and write a new one to replace it.
*Refused:* the draft's bare `act` as the whole set, because every trial of a prompt would show the held-out cases. Also today's `--held-out`, because two half runs are not one pass.

**Q3. Partial results.** They are printed and kept under `LINGTAI_HOME/evals/<ability>/<run>/`, summary included. The repository gets only finished full runs on the production model, **failures too**.
*Refused:* committing parts. They would bury the files that decide something.

**Q4. What needs a new run.** The command says so, by comparing questions. A full summary stores a hash of each case's exact prompt, schema and label. A dry pass rebuilds them in the browser and compares. This catches a changed page, snapshot format or browser library, which `measured` misses (`packages/verify/src/abilities.ts:331-339`). Code that measures or clicks does not change the question, and the dry pass proves it again for free.
*Refused:* prompt and model only, which misses the page. Also hashing source files: one shared `run.ts` would make every ability stale at each edit.

**Q5. Choice or effect.** Both, reported apart. A few inline lines of script in each act page write what happened, such as `[opened PR #1960]`. A case runs four production steps: open; check the text is absent; do; check it is present. Code alone decides both checks, so they cost nothing.

- The dry pass answers from the label, so it would have found the drop-down fault for free.
- The effect decides. If the model picks a word inside the right link and the link opens, that is right, and is noted.
- For a missing element, right means the step failed and nothing was written.

I agree with the owner on the card: the step names the title link, and the tool does not guess. One limit: the cases agent never sees the new page (0134 §5), so the agreed table of names must name the link.
*Refused:* choice only. A right choice can still do nothing, as with the drop-down.

**Q6. Pages of real size.** Start the board on an empty store, fill it from the repository's own seeds (`e2e/seeds/`), and save the page with its styles inside. Repeat rows with made-up names for more length. Each ability needs three pages over 300 lines and one over 600, at least one of them held out. The summary prints the range. I have not checked how long a seeded page is.
*Refused:* cleaning real pages. One missed name in a public repository cannot be taken back.

**Q7. Next.** `act`: every case that does more than open a page needs it, and its faults are known. Then `seed-params` (#1940), then `value` with `state`, which share a prompt, then `count`.
*Refused:* `value` first. It cannot be used on a page that must first be clicked.

## 3. Commands

| Command | Prints | Writes |
|---|---|---|
| `pnpm evals` | abilities, scenarios, counts, last full result | nothing |
| `pnpm evals --dry [names]` | each label's result; for a whole ability, `no new run needed` or the changed cases | nothing |
| `pnpm evals act/click act/select` | each case, cost, time, `part: 11 of 12 right; 5 held out, not run` | home folder |
| `pnpm evals act` | the same, for all ordinary cases | home folder |
| `pnpm evals act --full` | `passes`, `fails` or `incomplete` | home folder; repository if finished |

The bare command replaces the draft's `--list`. A paid command takes one ability and any number of its parts. Overlapping names run once.

Exit codes: **0**, all that ran was right, or the full run passed. **1**, something was wrong, incomplete or could not start. **2**, the command was refused and nothing was spent. **130**, Ctrl+C.

Refusals (exit 2) name what exists, and one wrong name refuses them all:

- `no scenario "clik" in act; it has: click, fill, press, select`
- `act/click/two-links is held out; it runs only with --full`
- `act/hover has no ordinary cases (2 held out)`
- `--full takes a whole ability, not act/click`

## 4. Pass and stale

**A pass** is one finished `--full` run on the production model: every case run three times, false alarms within the limit over the whole set, no other wrong grade. Parts never add up to a pass. The newest finished full run decides, so an older pass cannot hide a later failure.

**A passed ability is stale when** the prompt, schema or model changed; what the model sees of any case changed; or a case was added, removed, or had its step or label changed.

**It is not stale when** a case is renamed or moved, its `why` or `heldOut` changes, time passes, or deciding code changes and the dry pass is still right. If the dry pass is wrong, the ability is *broken*, which is worse.

Nothing turns an ability off by itself (0134 §2). A person records `passed`, naming the run. A unit test checks that the named summary is full, says `passes`, and has the same prompt and model.

## 5. Failure and edge cases

| Case | Rule | Test |
|---|---|---|
| Model outage | three failed calls in a row stop the run: `incomplete`, not `fails` | unit, fake model |
| Cap reached, or harness fault after spending | `incomplete`, with cost and reason; home folder only | unit |
| A prompt differs from its dry pass | stop: the page is not steady | unit, fake browser |
| Effect text present before the act | the label is refused | unit |
| Repository write fails | text printed, exit 1 | unit |
| Uncommitted changes | the summary says so beside the commit | unit |
| Ctrl+C | answers stay, no summary | existing rule |
| Two runs in one minute | second refused before any call | existing test |
| "Switch to the new tab" | the model is never asked (`packages/verify/src/run.ts:637-646`), so no eval case | integration test |

Restart, drain and duplicate delivery do not apply: one person runs one command.

## 6. Order of work

1. Names select parts; layout's cases move to `align/` (16) and `space/` (4); wrong names are refused.
2. `--full` replaces `--held-out`; parts stay out of the repository; outage and harness rules; run time recorded.
3. Question hashes, and `--dry` says what needs a new run.
4. The drop-down: on a `<select>`, `fill` chooses the option. No prompt change. Independent of 1 to 3.
5. The act eval, about 24 cases, the card included.
6. Larger layout pages.
7. The owner runs both with `--full`. Layout's two existing results are not a pass under this rule.

**ADR 0133:** §1 folders; §5 act before `seed-params`; §7 only full runs committed; §8 one ability per paid run; §9 commands. **ADR 0134:** §2 what makes an entry stale; §7 one full run, held-out rule, grading by effect, page sizes; *Order of work*. Open tickets #1642, #1940 and #1942 need an edit to match.

## 7. Costs, limits, cuts, decisions

**Cost.** At the trial's prices, a full act run is roughly $0.10.

**Limits.** Layout has ten faulty pages. Catching all ten still allows a true miss rate of about 26% at 95% confidence, so more faulty cases help more than more repeats. The hashes do not cover the version of the agent command.

**Cut first:** naming the changed cases, then the page sizes for `press` and `hover`. Keep `--full` and the effect check.

**For the owner:**

1. Is bare `act` a part, with `--full` for the pass? I recommend yes.
2. Does the effect decide when the model picks an inner element? I recommend yes.
3. Must layout pass on larger pages before it is turned on? I recommend yes.
4. How many false alarms may act have? I recommend none.

## 8. Fit

- **Architecture:** production prompts, runner and checks are reused. No event, projection, daemon or recipe changes.
- **Scale:** a dry pass takes about 0.7 seconds a case on small pages, which is fine for hundreds.
- **Needless complexity:** no tags, merged parts, result database or automatic runs.
- **Security:** names are matched against the list read from disk, never joined into a path. Pages hold made-up data and load nothing from the network.

---

Note to the coordinator, not part of the proposal: HEAD was the expected commit. `doc/council/workflow.md` does not exist at this commit, so I could not read it. Running `pnpm evals layout --dry` made pnpm install the worktree dependencies by itself (git-ignored `node_modules`); I did not intend that, and no tracked file changed. No paid eval was run.
