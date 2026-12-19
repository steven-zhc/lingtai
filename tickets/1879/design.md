# #1879: shape of the change

Step 5 is not one call. Read literally, the ticket's step 5 is "`run:` with the repeats param changed, then `taken-if:` answers `true`", and that cannot fail the ticket's own unit edge, *a repeats seed whose check cannot tell rows apart fails step 5*: with a check that filters on `title` and ignores `imprint`, step 4 changes `title` too and passes, and the after-check finds the first row and passes. The only call that sees the fault is a `taken-if:` before step 5's `run:`. So step 5 is three calls with only the repeats param changed: `taken-if:` answers `false`, `run:` answers `made: true`, `taken-if:` answers `true` (0132 §12 says the same: a second row is only known to be made if the check said it was absent first).

The proof is 3 calls for a seed that declares no params, 4 with params, 7 with `repeats:`. Each call is one command and no model.

## 1. Where it is

- **`packages/verify/src/seed-prove.ts`**: `proveSeed`, pure of the shell, the model and the log: the command call is handed in. It returns `{ proven: true }` or the first `WrongAnswer` (step, the call, the params it used, the answer, what it must have answered). `wrongText` is the one line that goes back: `step 4 — taken-if with params no line has made (title="Dune…") answered {…}; it must answer taken: false`.
- **`packages/verify/src/seed-loop.ts`**: `makeSeedProof` shares `lineOver` with `makeSeedPort`, so the params call, the parents, the shell and the log are written once. The parents are made as a line makes them; the lowest seed is proved instead of made. A wrong answer is `SeedNotTaken` carrying `wrongText`.
- **`apps/cli/src/seed-port.ts`**: `seedProofOver` wires the same sandbox as `seedPortOver`.
- **`apps/cli/src/verify-seed.ts`**: `prove: true` (set by `seed write` and `verify init`; `seed run` leaves it off) calls `seedProofOver` and opens no browser and runs no case. Success prints `proven`; a wrong step prints `did not take: <the step's line>` and exits 1. The environment, the sandbox or the model failing is exit 2.
- **`apps/cli/src/seed-branch.ts`**: the `did not take:` line goes into the next brief verbatim with the end of `seeds.log`; the closing lines say `proven` or `not proven`. #1875's two-line repeats try (`secondLineOf`, `TryResult.repeats` and `events`, `sameExcept`) is deleted.
- **`apps/cli/src/verify-init.ts`**: see §4.

## 2. Step semantics (one environment)

The chain's parents are made first; then, for the lowest seed with the params `P` the params call chose:

1. `taken-if(P)` answers `taken: false`.
2. `run(P)` answers `made: true`.
3. `taken-if(P)` answers `taken: true`.
4. `taken-if(other(P))` answers `taken: false`. Skipped only when the seed declares no param.
5. Only when the seed has `repeats:`, with `P5` = `P` but for the repeated param changed: `taken-if(P5)` answers `false`, `run(P5)` answers `made`, `taken-if(P5)` answers `true`.

Any other answer, `is_error` included, is that step's wrong answer and stops the proof; `is_error` is never read as `false`. A step's own failure to run (a command killed at the deadline, a stop) is not an answer and is the line's failure, as for any line.

**`other(P)`** changes every declared param, and only those. The value keeps its form and gets a suffix **appended at its end**: digits after a digit, letters after a letter (upper case after an upper-case one), letters after anything else (`Dune` → `Dunejxq`, `42` → `427`). The suffix is made from a nonce drawn at random once per proof (six characters of a UUID, a fixed one in a test), so it is not a value any line has made; step 5 uses the nonce twice over, so its value differs from step 4's. A declared param whose value is empty becomes the suffix alone: an empty value is a value to change, not an exemption — only a seed that declares no param is proved by steps 1 to 3, and says so in `seeds.log`. Step 4 changes values for a `taken-if:` call only; nothing is made with them.

## 3. Time and the log

One deadline, the environment's `timeout`, bounds the params call, the parents and all of the proof's calls together, as it bounds one line today; running out is `killed at the timeout` at the call that met it and goes back to the agent as that step's answer. There is no fresh deadline for step 5. An operator sizes `timeout` for the sum of the calls (up to seven for a seed with `repeats:`).

`seeds.log` gets each call's command, its params when they are not the chosen ones, its output, exit code and the answer read from it, and `<seed>: proven` at the end.

## 4. `verify init`

`verify init` proves the example seed the same way, and a seed lands only once it is proven. `trySeed` gets a callback for the lines the proof printed; the wrong step is read from them and goes back to the agent as a second seed draft (the seed prompt, the seed it wrote, and the step as the proof said it), up to `MAX_TRIES` drafts in all. A seed that is proven on any of them is the one written. A seed that is still not proven on the last, or whose revised draft is refused, **is not written**: no file, no `git add`, and the line says which step. A seed that could not be tried (the environment or the sandbox, exit 2) says so and is written with a note, as before: nothing was learnt about the seed. Once a draft has been answered wrong, though, a later draft that could not be tried is not written either: the seed was known faulty and its fix was never proven.

## 5. Tests

- `seed-prove.test.ts`: a check that ignores its params fails step 4; a declared param with an empty value is still proved by step 4; a repeats seed whose check cannot tell rows apart fails step 5; a good seed passes with 4 or 7 calls; `is_error` is that step's wrong answer; a seed with no params is steps 1 to 3; `otherValue` keeps the form.
- `seed-loop.test.ts`: the proof makes one params call and calls only the commands the steps name.
- `seed-branch.test.ts`: the loop's notes carry the `did not take:` line; the closing lines say `proven` / `not proven`.
- `verify-init.test.ts`: a seed never proven is not written and no `git add` names it; the agent is sent the wrong step; a seed proven on the second draft is written without a note; a seed that could not be tried is written with the note.

## 6. Brief and restart

`write-seed/SKILL.md` §5 says the five answers and that the first wrong one comes back as one line; §8's repeats paragraph says step 5 asks `taken-if:` before the second `run:`. The `seed write` and `verify init` help say *proves* and *proven / not proven*. `packages/verify` is on the verification path: after this lands, `pnpm lingtai restart "picking up #1879"` (#1858).
