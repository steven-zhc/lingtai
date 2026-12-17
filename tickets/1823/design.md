---
seeds: [attempt, pr-history, ticket]
---

## Who changes the three seeds

The `seeds:` list above is what lets edits under `e2e/seeds` through. `designedSeedsIn` (`packages/conductor/src/designed-seeds.ts:32`) reads it from this note. `casesCheckOf` (`conduct.ts:2732`) and the reviewer's prompt (`seedsReviewBlock`, `packages/actions/src/agent-action.ts:766`) then accept a change under `e2e/seeds` only if the note names that directory. Without the list, any change there is *"one the ticket does not call for, and it is a blocking finding"*.

The answer on #1823 decided that **an operator marks `pr-history`, `ticket` and `attempt` by hand on the branch**. So the list exists so the operator's commit passes. It is not an instruction to you. **Do not edit anything under `e2e/seeds`.** The `Done when` box about the three seeds belongs to the operator. Your part is the code, which must read those three files once they are marked.

There is an ordering trap. Until your parser lands, a marked `SEED.md` is refused by today's reader: `merged?` fails `PARAM_NAME` (`seed-lint.ts:14`, `/^[a-z_][a-z0-9_]*$/`) at `seeds.ts:84`. So whichever commit lands first, nothing passes until both are on the branch. Don't "fix" this by loosening `PARAM_NAME`.

## Shape

**`Seed.params` stays `Record<string, string>`, keyed by the bare name.** Put the markers beside it as two new fields on `Seed` (`seeds.ts:17`):

```ts
optional: readonly string[]          // every optional param: each `name?` and each member of a one-of
oneOf: readonly (readonly string[])[]
```

This is the decision that isn't obvious from the ticket. Today every reader of `params` takes its keys as environment variable names:

- `paramExports` filters on `PARAM_NAME` (`seed-lint.ts:109-111`, *"The names were held to `PARAM_NAME` when the seed was read"*).
- `seedLint` is handed `Object.keys(params)` (`seeds.ts:111`).
- `asParams` checks `Object.hasOwn(seed.params, key)` (`seed-loop.ts:221`).
- `paramsSchema` turns the keys into schema properties (`seed-loop.ts:205`).
- `verify-seed.ts:195, 249, 429` print them.

If `?` is removed in `parseSeedMd` and never stored, `closed?` cannot reach any of these. That is the *Watch out*, enforced by construction rather than by a check in each reader.

### `parseSeedMd` (`seeds.ts:79-90`)

- For each key, remove one trailing `?`, then run the existing `PARAM_NAME` check on what's left. `paramNameRefusal` should name the key as written.
- Refuse when two keys strip to the same name (`closed:` and `closed?:`). This edge isn't in the ticket; I decided it, because YAML would otherwise keep both.
- Read `map['one-of']` in either of two forms:
  - one list of names (`one-of: [until, red]`, as ADR 0132 §12's example at line 312 writes it);
  - a list of such lists, for the ticket's *several `one-of` lists*. YAML allows only one `one-of:` key per map, so this is the only way to declare more than one.
- Refuse, each with its own sentence, as `seeds.ts` already does for malformed frontmatter:
  - a list shorter than two names;
  - an entry that isn't a string;
  - a name that isn't a declared param;
  - a name repeated within one list or across lists.

  Write each refusal like the existing ones, saying what to write instead.
- Add every `one-of` member to `optional`, whether or not it was written with `?`.

### The params call (`seed-loop.ts`)

**`asParams` (`:209-229`).** After the loop at `:220-225` collects `chosen`, and before `:227` fills unset params with `''`, check each `oneOf` group. If two or more of its members are non-empty, return `{ why: '<seed>: set exactly one of until, red, not both' }`. That goes through the existing *"the params answer was outside the schema"* path (`:351-354`), which ends the line with `didNotTake` and names the seed. This is the *refused like any unreadable answer* the ticket asks for. There is no params retry in `seed-loop.ts` itself, so don't add one.

Setting none of a group passes. ADR 0132 §12 says *"exactly one is given"*, but the ticket's Edges decides that the seed's own command refuses the case where none is set, so the prompt asks for one and the code doesn't enforce it.

**Don't put the group into the JSON schema** (`paramsSchema`, `:197`) as `oneOf` or `required`. Structured-output schemas don't reliably support those, and the check above is the one you can unit-test.

**`paramsPrompt` (`:233-257`).**

- Delete the third sentence of the rules paragraph (`:240`, *"Only two kinds of param may be left empty … never set both."*).
- Keep the first sentence (`:238`, *make one up when the sentence names none*), but scope it to required params.
- Add one rule: *an optional param the sentence does not call for, or says there is none of, is `""`; never a word that stands for nothing, such as `none`, `0` or `n/a`; of each one-of group set exactly the one the sentence calls for and leave the others `""`.*
- Build the per-seed listing at `:254` from the markers. Mark each optional param `(optional)`, and add a line per group: `One of: until, red`.
- `paramsPrompt` isn't exported. Pin it through the existing harness's `h.paramCalls[0]!.prompt` (`packages/verify/unit/seed-loop.test.ts:41,55,641`), not by exporting it.

**The log line at `:405-407`** (*"`params <seed>: <key> is empty`"*) is how a required param left empty *says so*. It still fires for optional params too. Leave it; it's a trace, not a refusal.

## Other places

- **`apps/cli/src/verify-seed.ts`**
  - Text listings (`:249`, `:429`): mark optional params and show one-of groups.
  - `--json` (`:215-221`): add `optional` and `oneOf` beside `params`, and leave `params` unchanged.
  - Help text: say that a param without `?` is required, and that a description saying *left out, …* no longer makes it optional.
- **`apps/cli/assets/skills/write-seed/SKILL.md`** (the params bullet at `:20`) and **`apps/cli/assets/e2e/example.md`**: teach `name?:` and `one-of:` with the `attempt` example from 0132 §12.
- **ADR 0132**: line 451 says *"Decided 2026-12-16 and not built: `name?:` and `one-of:` …"*. Remove that clause and update the *partly built* note in the Status line (`:3`). §12 already states the rule (`:317-327`). Edit the ADR in place: `doc/decisions/` takes edits, and this doesn't contradict the ADR, it builds it.
- `placeholders.ts:6`, `seed-lint.ts`'s `seedLint` and `runnableParts`: unchanged. They only see bare names.

## Tests (unit only)

- **`packages/verify/unit/seeds.test.ts`**:
  - `?` is stripped and the name is recorded as optional;
  - `one-of` in both forms, with members becoming optional;
  - each refusal: short list, undeclared name, name in two lists, `x` and `x?` both declared, a bad name after stripping (`9x?`).
- **`packages/verify/unit/seed-loop.test.ts`**:
  - the params prompt contains `(optional)` and `One of: until, red`, and does not contain `instead of another` or `says what happens when it is left out`;
  - an answer setting both `until` and `red` ends with `outside the schema` naming them, like the test at `:179`;
  - an answer setting neither passes, with both `''`.
- Any existing fixture that builds a `Seed` literal needs the two new fields. Let `pnpm typecheck` find them rather than giving the fields defaults.

Nothing here needs `pnpm test:integration`. Whether #1821's UC1 then passes is settled by the next `seeds.log`, not by these tests: its `params pr-history:` line should read `closed=""`, and the `taken.ts` turn should exit 0.
