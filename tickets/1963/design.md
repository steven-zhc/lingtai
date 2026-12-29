---
(no seeds)
---

Ignore the block above. The note follows.

## Where the memory lives: in the runner, not the port

The ticket says "the line runner keeps" what each `given:` made. Two places could hold that, and only one of them knows where a use case begins.

- **The port outlives a use case.** `apps/cli/src/verify.ts:408` builds `seed` once and `withSeed()` (`:409`) hands back that same port after a `reset`. `runCases` swaps the port only when `between` returns a new one (`packages/verify/src/run.ts:997-1002`: `...(next.success.seed === undefined ? {} : { seed: next.success.seed })`). If the memory lived in `lineOver`'s closure (`seed-loop.ts:219`, next to `lines`), it would carry over into the next use case in exactly the case the ticket names: "the environment is reset and the same port is used again".
- **`runSteps` runs once per use case** (`run.ts:371`, called per `uc` at `run.ts:1011`). So the list is a local in `runSteps`, next to `doStep`. A new use case starts empty because each call has its own local, and nothing has to clear it.

What follows from that:

1. **`Seed` (`packages/verify/src/ports.ts:68`)** takes an optional third argument: `before: readonly GivenRan[]`. Each `GivenRan` is `{ seed: string; sentence: string; params: Record<seedName, Record<string,string>> }`. The sentence is the expanded one. The port must build these records, because `expand(sentence, deps.vars)` is called in the port (`seed-loop.ts:282`) and the runner never sees the expanded text. So the success value gains `ran?: GivenRan`: the lowest seed's name, `expanded`, and `checked.params` for every seed in the chain (`seed-loop.ts:316`, `paramsOf`). Every seed in the chain goes in, including ones `makeOne` skipped because `taken-if:` said they exist (`:378-382`). Their params are the ones they were asked with, which is what the ticket's edge requires.
2. **Both additions are optional, on purpose.** Seven unit files fake a `Seed`, along with `baseSeed` at `apps/cli/src/verify.ts:229`. With an optional argument and an optional result field, all of them still type-check unchanged. `makeSeedProof` and `seed run` call with two arguments, so `before` is `[]` there, and that path stays byte-identical.
3. **The runner adds a record only once the line has taken.** In the `given` case (`run.ts:486-538`), push `seeded.success.ran` just before `return note === null ? ok : …` at `:538`. That is after the `taken-when` check (`:500-537`). A `taken-when` that answers NO returns at `:534`, and that line did not take, even though the port returned success. If the push happened right after the port call, that line would be remembered. The fourth test in the ticket's *Done when* (a line that did not take is not in the next prompt) should cover this NO case as well as a `SeedNotTaken`.
4. **`paramsPrompt(chain, sentence, refused?, before = [])`.** The new parameter goes last, so the existing call in `prompt-builders.test.ts:57,61` stays the same and still pins today's text. When `before` is empty, the function builds no new element at all: no empty string and no blank line. Put the paragraph after the seed blocks and before `The sentence: …`. The `refused` paragraph stays last (`seed-loop.ts:201-203`), so the ask-again carries the new paragraph without any extra code. Write each earlier line as its seed, its expanded sentence and one `seed: k=v, …` line per chain seed. The paragraph must say that a seed of *this* chain made by an earlier line keeps those params unless the sentence asks for another one. Add one pinned-text test for the non-empty case next to the existing one.
5. **`lineOver` passes `before` through** to its `paramsPrompt` call at `:293`. Also log one line per earlier line under `=== given:` (for example `before: attempt (project, ticket, attempt)`). Without it, `seeds.log` has no way to show that a second line was given the first.

## Why not let the port remember and add a `begin()` call

That would also work. But it adds a second port method that `runCases` must remember to call after every `between`, and every fake must then stub it. A local in `runSteps` cannot be forgotten.

## The ADR

ADR 0132 (`doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md`) is the current topic ADR, from 0100 on, so the change is an edit to it, not a new file (CLAUDE.md: "A decision that changes is an edit to its topic's ADR"). Change *Composing* at `:384-393`. It now says the call "is given every seed's `params` in that chain and the sentence". Add that it is also given the earlier `given:` lines in the same case that took, with the params their chains ran with. That addition is what makes the next sentence there true: "A second `given: attempt …` in one case therefore does not make the same attempt again".

## What settles it after a run

No unit test can show that the model actually keeps the params it is told to keep. A run's `seeds.log` can:

- the second line's `params attempt: …` (`seed-loop.ts:324`) should equal the first line's;
- there should be an `attempt: skipped (taken)` (`:380`) and no `[attempt run]`.

The prompt itself goes to the model call with `callId` `verify:<stamp>:seed:<n>:params` (`:296`). What stands in before merge is the second unit test in *Done when*: a scripted model repeats the parent's params, and `run:` is called once. Nothing in this change needs `pnpm test:integration`.
