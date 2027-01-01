| | |
|---|---|
| **Problem** | `pnpm evals layout click` drops the second name without a word and pays for every ordinary case, and the ordinary run and the held-out run each end in `passes`, each with its own false alarm, so layout has no pass at all. |
| **Want** | `pnpm evals layout/align` runs a part, for a quick answer, and is never a pass. `pnpm evals layout --full` runs the whole ability, held-out cases included, and only that can pass. |
| **Fix** | The command takes names; `--full` and `--list` are added and `--held-out` is removed; only a full run writes into the repository. |
| **Watch out** | **A part writes nothing in the repository, the prompt snapshot included.** The two saved summaries end in `passes` and are half runs: nothing may read them as a full result. A wrong name is refused before anything is spent. The agent never runs `pnpm evals`. |

---

**The evidence.**

- The first word that is not a flag is the eval's name and a later one is dropped: `apps/cli/src/evals/run.ts:98`.
- A paid run takes the ordinary cases, or with `--held-out` only the held-out ones: `run.ts:139`.
- Each set gets its own `passes`, `fails` or `incomplete`: `apps/cli/src/evals/score.ts:39-43`. `evals/layout/results/2026-12-31-0242.md` (14 ordinary) and `-0247.md` (6 held out) each end in `passes`.
- ADR 0134 §7 says the held-out cases have to pass too.
- The one eval is named in `run.ts:29`, and the paid run names layout in its paths and ability lookup (`:212`, `:254`, `:268`, `:286`).
- A second run in one minute is refused only by a folder under this `LINGTAI_HOME` (`run.ts:213-219`), while the summary is written to `results/<run>.md` in the repository (`:286`).
- The summary records no duration (`score.ts:164-205`).

## Names

A name is an ability (`layout`), a scenario (`layout/align`) or one case (`layout/align/off-left-2px`). A case named twice runs once.

Scenarios, held-out cases and `--full` are for what is on the list of abilities and actions (ADR 0134 §2): layout now; act, seed params (#1940) and style (#1642) when their evals are built. They do not decide the judge's eval (#1938) or the reviewer's (#1941).

## Commands

| Command | Does | Writes |
|---|---|---|
| `pnpm evals --list` | abilities, scenarios, counts (ordinary and held out), the last full result | nothing |
| `pnpm evals --dry [names]` | proves the labels, held-out cases included; the names may be of several abilities; with none, all | nothing |
| `pnpm evals layout/align layout/space` | the ordinary cases of those parts; ends `part: 14 of 14 right; 6 held out, not run` | `LINGTAI_HOME` |
| `pnpm evals layout` | the same, for every ordinary case | `LINGTAI_HOME` |
| `pnpm evals layout --full` | every case; ends `passes`, `fails` or `incomplete` | `LINGTAI_HOME` and the repository |

- A paid run takes one ability and any number of its parts. It never takes a held-out case: naming one is refused. `--dry` accepts it.
- A part exits 1 where any case is wrong, a single false alarm included.
- `--model` works on a part and is refused with `--full`.
- `--full` is refused with a part's name, and while any scenario of the ability has no ordinary case or no held-out one.
- A wrong name, an empty choice, or two abilities in a paid run: refused before anything is spent, and the message lists what exists.
- Exit codes: 0 right or passed, 1 wrong or incomplete, 2 refused, 130 Ctrl+C.
- A paid run still proves the labels with a free dry pass before its first call (`run.ts:174-188`).

## A full run

- A fault, an unresolved label or a wrong grade in its free dry pass ends it *incomplete*, at no cost, with its reason, and the summary is written.
- The ordinary cases run first. Where they fail, it stops and ends `fails`, and no held-out case is sent to the model. That run is finished.
- **A pass** is a finished full run on the production model, every case run three times, the false alarms of ordinary and held-out cases counted together against one limit, no other wrong grade, and its summary saved.
- **Incomplete** is a run that hit the $5 cap or met a fault that is not the model's (a failed measurement among them). It writes its summary, with its cost and its reason.
- A model call that fails or times out is *no answer*, as today, not a fault.
- Every full run that ends puts its summary in the repository, failed and incomplete ones too. Only a full run writes the prompt snapshot.
- Where a summary of that name is already in the repository, the run is refused before anything is spent, whatever `LINGTAI_HOME` it is run from.

## Where results go

A part's result is printed and kept in `LINGTAI_HOME/evals/<ability>/<run>/`, beside its answers and grades.

Every summary says how long the run took, and the range of snapshot lines the model was given (smallest to largest).

The two summaries under `evals/layout/results/` stay as they are and are not read as full runs.

## ADR changes, in the same diff

- `doc/decisions/0133-…` §1: a full run writes the snapshot. §7: a part stays in `LINGTAI_HOME`, a full run is committed. §8: a run takes one ability; one stopped by the cap or a fault is *incomplete*. §9: the command line above.
- `doc/decisions/0134-…` §7: a pass is one full run; a part is never a pass; the false-alarm limit is counted over both sets; a held-out case that failed and is then studied becomes an ordinary one, and a new one is written in its place.

## Edges

- **Ctrl+C or a crash**: no summary is written, as today (#1996), and an older summary stays the last one. Answers already saved stay in `LINGTAI_HOME`.
- **A label that finds no element, or a wrong grade, in an accepted full run's dry pass**: it stops before any paid call, exits 1 and saves an *incomplete* summary with the case, the reason and zero cost. Today both leave before the paid run starts (`layout.ts:155-159`, `:222-224`; `run.ts:174-189`), which would leave an old pass as the last thing seen. `--dry` alone says *broken* and writes nothing.
- **Two runs in one minute**: refused by name before the first call, for parts and full runs alike.
- **A summary that cannot be written**: the run is not a pass, is said on the screen, and exits 1.
- **The cap or a call over $0.30** in the held-out half: `incomplete`, never `passes` on the ordinary half alone.
- **A scenario with no case**: listed by `--list` as empty; naming it is refused as an empty choice.
- **`--list` with a missing or unreadable summary**: says none, and does not fail.
- A daemon restart, a pause, a drain: not applicable.

## Out of scope

- Saying whether a new full run is needed: E3.
- The act eval (E5) and large pages (E8, E7).
- Turning `layout` on, and any paid run.
- `evals/README.md` (#1942).

## Done when

- [ ] `apps/cli/unit/` proves with fakes: a part writes nothing under the repository and says how many it left out; a part with one false alarm exits 1; a held-out case named in a paid run is refused and accepted by `--dry`; `--full` runs ordinary first and stops when they fail; one false alarm in each half fails a full run; each refusal in *Commands* exits 2 before any model call.
- [ ] And: a fault, an unresolved label and a wrong grade in a full run's dry pass each write an `incomplete` summary with the case, the reason and no cost, and `--dry` alone writes nothing; a full run that hits the cap or a fault writes one with cost and reason; an interrupted one writes none; a failed model call is *no answer*; a summary already in the repository under the run's name, with an empty `LINGTAI_HOME`, refuses before any model call.
- [ ] And: the duration and the line range are in the summary; `--list` writes nothing and does not count the two old summaries.
- [ ] `--held-out` is gone.
- [ ] The ADR changes above are made.
- [ ] `pnpm test`, `pnpm typecheck` and `pnpm lint` pass; no number in `effect-ratchet.baseline.json` and no `HOST_EDGES` row moved up. Nothing reachable from `apps/cli/src/entry.ts` imports `apps/cli/src/evals/`.

## Related

- #1995 decided the grades and `--dry`; #1996 the paid run, the caps, `--held-out`, the summary, and none on Ctrl+C. This replaces its two half runs.
- The folders ticket (E2a) set `cases/<scenario>/<case>/`.
- ADR 0133, ADR 0134 §7.
