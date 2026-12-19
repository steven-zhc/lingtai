---

# #1875: the shape

## The decision the ticket leaves open: what "marks as repeatable" is

The mark is one frontmatter key, `repeats: <param>`. It names the param that tells one row from another. The loop does not read the description for *one of several*. ADR 0132 §12 already sets that rule for optional params: *"Which params are optional is read from the frontmatter, never from a description's wording"*. The same reasoning applies here. The loop also has to know **which** param to vary, and only a key can tell it that.

- **Reader.** `parseSeedMd` (`packages/verify/src/seeds.ts:58-156`) gains `repeats: string | null` on `Seed`, beside `oneOf` (`seeds.ts:25`). Each refusal says what to write instead, as the `one-of` refusals at `seeds.ts:113-125` do. `repeats:` is refused when:
  - it names no declared param;
  - it names an optional param or a `one-of` member, because an empty value cannot tell two rows apart;
  - the seed does not end in `taken-if:`. With `taken-when:` or nothing, there is no pre-check, so the second line is never skipped and the second try would prove nothing.
  - the `taken-if:` command does not name it. Use `namesAParam` (`packages/verify/src/seed-lint.ts:73`) with `[repeats]`. This static check catches the bookinstance seed for free, before any model call. The run-time second try still matters: it catches a check that names `"$imprint"` but does not filter on it.
- **Skill.**
  - §8 of `apps/cli/assets/skills/write-seed/SKILL.md` (lines 110-125) gets the ticket's paragraph. It applies only when two rows with the same visible attributes are normal: copies yes, authors and genres no. Such a seed declares the distinguishing param, names it in `taken-if:`, and writes `repeats: <param>`.
  - §1's frontmatter list (lines 17-29) gains the key in one line.
  - A seed without the key is unchanged everywhere. Existing seeds in projects stay valid.
- **ADR.** 0132 §12 lists the frontmatter as *"`name`, `description` … `needs` and `params`"* (`doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:309`). This change adds a key and contradicts nothing. Under CLAUDE.md's *"A decision that changes is an edit to its topic's ADR"*, it is an edit to §12's list and to its *Composing* bullet, not a new file.

## The second try happens inside the first, not after it

The ticket says *same environment*. A second `session.verify` call cannot give that. Each call is a whole `verifySeed`: it starts its own environment (`apps/cli/src/verify-seed.ts:623-644`) and tears it down when `hold: false` returns (`verify-seed.ts:846`, `seed-branch-live.ts:300-309`). A second call would run against an empty database, and the check would find nothing to skip on.

So the try becomes **one use case with two `given:` steps**. Today the use case is built with one step at `verify-seed.ts:732-736`; build it with two when the seed has `repeats`. ADR 0132 §12 already promises the behaviour this tests: *"A second `given: attempt …` in one case therefore does not make the same project again, and does make a different one."*

- **The second step's sentence.** The first step's sentence, followed by a clause that lists the first step's chosen params (from its `params` event) and asks for the same values except a different `<repeats>`.
- **Where the params come from.** They are still chosen by the params call (`packages/verify/src/seed-loop.ts:339-381`). No new port argument: `Seed` stays `(name, sentence)`.
- **Cost.** One params call plus the seed's turns, inside the same `verify` call. It is spent from the bound `seed write` already hands that call (`seed-branch.ts:697-706`), so nothing new has to be counted.

## What `seed write` reads the verdict from

A skipped `given:` is a passing step. The port reports `skipped` and continues (`seed-loop.ts:556-560`). The use case comes out `passed`, and `verifySeed` prints `took` (`verify-seed.ts:814-819`). The exit code therefore cannot show this failure, and the printed gutter lines (`verify-seed.ts:710-726`) are display text, not something to parse.

The fix: `verifySeed` passes each `SeedEvent` (`seed-loop.ts:183-186`) to an optional `report` callback, either in its options or its parts. `tryIn` collects them into a new `TryResult.events` (`seed-branch.ts:84-93`). In the loop, the existing `tried.success.code === 0` branch (`seed-branch.ts:723-726`) then decides the outcome of a `repeats` seed by what happened to the lowest seed on the second line:

| What happened on the second line | Outcome |
|---|---|
| `took` | took |
| `skipped` | not taken. One `notes.push`, then `continue`, like the not-taken path at `seed-branch.ts:743-747`. The note says that a second `<name>` with `<param>` changed was skipped as already there, so its `taken-if:` cannot tell two apart. |
| Its `params` event shows `<repeats>` equal to the first line's value, or another param of the lowest seed changed | The second try proved nothing. This is the params call's fault, not the agent's, so the agent is not sent back. Use the existing "could not be tried — it is not known whether it takes" exit (`seed-branch.ts:740-741`, code 2), naming the param. If another param such as `status` changed, the check would not skip anyway: that is exactly how round 0 of the evidence hid this. |
| Red: the second line did not take | The verdict and the seeds.log tail go back as they do today. `verifySeed` already returns 1 for it. |

## Edges the ticket does not decide

- **Bound or interrupt during the second line.** Handled by the existing `exhausted`/130 branches (`seed-branch.ts:715-722`). They run before the code-0 check and need no change.
- **`verify init` and `seed run`.** Neither gets the second try. `seed run` (`verifySeed` with no `repeats` handed in) still runs one line. The second step exists only when `tryIn` asks for it. Read the seed's `repeats` in `verifySeed` after the seed is chosen, gated on a flag that only `tryIn` sets.
- **Parents on the second line.** They are skipped because their params are equal. That is correct and is not judged. Only the lowest seed's event counts.

## Tests (unit only; nothing here needs `pnpm test:integration`)

- **`seeds.ts`.** Parse and refusal cases for `repeats`, including a `taken-if:` that does not name it.
- **Seed loop.** A two-line use case against the fake shell. The first `taken-if` exits non-zero, then 0; the second line's pre-check exits 0 when the check ignores the param, and the test asserts a `skipped` event for the lowest seed. This is the ticket's *Unit* line.
- **`apps/cli/unit/seed-branch.test.ts`.** Its fake `verify` (`:128`, `:276`) returns `events`:
  - a skip on the second line sends the agent back with the note and runs another round;
  - a `took` on the second line ends `took`;
  - a seed without `repeats` is judged by `code` alone, as today.

Nothing under `e2e/seeds` changes.
