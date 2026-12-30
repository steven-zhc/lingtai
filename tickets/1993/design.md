## Design note: #1993, the list of what acceptance can check

### Where it goes

`packages/verify/src/abilities.ts` is a new module. It holds the data and three pure functions: `abilityOf`, `promptIdOf` and `measured`. It reads from these places:

- From `run.ts`: the prompt builders (`run.ts:113-131`), the schemas (`ACT_SCHEMA :55`, `EXTRACT_SCHEMA :76`, `COUNT_SCHEMA :92`, `PLACE_SCHEMA :103`, `JUDGE_SCHEMA :132`) and `stateFamily` (`:183`). Import `COUNT_SCHEMA` and `PLACE_SCHEMA` from `./run.ts` directly, because the index does not export them.
- From `cases.ts`: `subjectOf` (`:84`) and `Step` (`:20`).
- From `seed-loop.ts`: `paramsPrompt` (`:185`).
- From `ports.ts`: `STEP_MODEL` and `LOOK_MODEL`.

Nothing reads from `abilities.ts`. `run.ts`, `translation.ts`, `cases.ts` and `acceptance-action.ts` are not edited. `index.ts` gains one export line, which carries `ABILITIES`, `abilityOf`, `measured`, `promptIdOf` and the types.

For the hash, use `createHash('sha256')` from `node:crypto`, as `translation.ts:152` (`sentenceHash`) and `allure.ts:66` already do in this package. It is not IO, so the module stays pure and the effect ratchet does not count it.

### What each entry asks

**The placeholders.** Each `prompt` is built once, at module load, by calling the production builder over one shared object of fixed placeholders (`'<snapshot>'`, `'<description>'`, `'<instruction>'`, `'<question>'`, `'<screenshot path>'`, and so on). Keep that object as a single `const`, so that every entry hashes over the same inputs. Changing a placeholder changes every prompt id at once, which is correct: it is the same as editing every prompt.

**Two calls whose builders have two branches.** In both, the branch only adds one line of input; the instructions above it are the same.

- `value` uses `extractPrompt`, where `address` is null for an element and a string for the URL (`run.ts:117-118`, called at `:688-693`). Use one ask with `address: null`.
- `layout` uses `placePrompt`, where `b` is null for the window (`:125-126`). Use one ask with `b` set.

`prompt-builders.test.ts` already pins both branches.

**The table.**

| entry | asks |
|---|---|
| `text` | `[]`: when the subject is the page, the runner reads the page's text with no model (`run.ts:633-636`, *"code reads its visible text, no model, no retry"*) |
| `value` | `extractPrompt`, `EXTRACT_SCHEMA`, `STEP_MODEL` |
| `count` | `countPrompt`, `COUNT_SCHEMA`, `STEP_MODEL` (`run.ts:654-659`) |
| `state` | `extractPrompt`, `EXTRACT_SCHEMA`, `STEP_MODEL`. The model only names the element and code reads its ARIA state (`run.ts:731-733`, *"The model only named the element: code reads the state the page declares"*) |
| `style` | `[]`. There is no builder: the runner skips the step (`run.ts:572-573`, `'not run before #1642'`). `built: false` says why, and an empty `asks` keeps `promptIdOf` null rather than hashing a prompt that is never sent |
| `layout` | `placePrompt`, `PLACE_SCHEMA`, `STEP_MODEL` (`run.ts:795`) |
| `appearance` | `lookPrompt`, `JUDGE_SCHEMA`, `LOOK_MODEL` (`run.ts:435`) |
| `open` | `[]` |
| `act` | `actPrompt`, `ACT_SCHEMA`, `STEP_MODEL` (`run.ts:602`) |
| `given` | first `paramsPrompt([oneMadeUpSeed], '<sentence>')` with `schema: null, model: null`, then `lookPrompt`, `JUDGE_SCHEMA`, `LOOK_MODEL`, the `taken-when:` check (`run.ts:518`) |

The made-up seed is a literal of the `Seed` type in `seeds.ts:19`, with every field filled. Call `paramsPrompt` with no `refused` and no `before`, because its comment says *"what an eval grades is the first (no `refused`)"* (`seed-loop.ts:182-183`).

**`promptIdOf`.** Hash `JSON.stringify(entry.asks.map(({ prompt, schema }) => ({ prompt, schema })))`. Key order is stable because the schemas are object literals and `asks` is built in a fixed order. Return the first 12 hex digits, or null when `asks` is empty.

### `measured(entry, models?)`: the order the answers are checked in

The ticket gives the four answers but not which one wins when several apply. Check in this order:

1. **`never`**: `passed` is null.
2. **`changed`**: `promptIdOf(entry) !== passed.prompt`. A new prompt is changed whatever the models are.
3. **`unknown`**: some ask's model in effect is null. The model in effect for ask `i` is `models?.[i] ?? entry.asks[i].model`.
4. **`changed`**: the models in effect differ from `passed.models`, compared position by position.
5. **`measured`**: none of the above.

Type `models` as `readonly (string | null | undefined)[]` in the order of `asks`. An `undefined` means "use the entry's own model", so a caller can override only the seed model at index 0 of `given`. Export the answer as a string-union type.

### `abilityOf`: follow the runner's order, not the ticket's

The ticket lists the `check` branches as *count, state, text, value*. The runner tests the page subject first: `checkValue` returns at `run.ts:633` before it looks at `count =` (`:652`) or the state (`:731`). So a check worded `the page count = 3` is really read as text, by code.

`abilityOf` should name what actually checks the step, so use the runner's order:

1. `subjectOf(d) === 'page'` → `text`
2. `op === 'count ='` → `count`
3. `stateFamily(step) !== null` → `state`
4. anything else, the address included → `value`

Add a unit case that pins `check: the page count = 3` → `text`.

The other kinds map like this: `do` → `act`, `open` → `open`, `given` → `given`, `style` → `style`, `align` and `space` → `layout`, `look` → `appearance`, `untranslated` → `null`. End the switch with a `default` that assigns `step` to a `never`. That makes a new `Step` kind a compile error, which is the ticket's first edge.

### Examples and the tests

Write each example as the full step line, for example `check: the title of "Book 1" = "Dune"`. The test splits it at the first `': '` and calls `parseStep(1, word, rest)` (`cases.ts:262`, signature `(line, word, rest)`).

Only the `right` examples are held to parse and to come back to their own entry. A `wrong` example is wrong for its stated `why`, and many of them parse anyway: `do:` accepts any text (`cases.ts:271`). So the test checks only that each `why` is non-empty, never that `parseStep` refuses the example.

The `given` examples need a seed name that matches `SEED_NAME`.

### The model rename

`ports.ts:8` and `:11` become `'claude-haiku-5-5'` and `'claude-sonnet-5-6'`. The same port already sends this full form: `DEFAULT_SEED_MODEL` (`packages/recipe/src/verify-block.ts:25`) goes out through `seed-loop.ts:316`. Leave `DEFAULT_CHECK_MODEL` (`:28`) at `'haiku'`.

What moves with the rename:

- The model name recorded on receipts and on a look's result (`run.ts:403`, `:480`).
- The `byModel` key in `apps/cli/src/verify.ts:699-703`.

What does not move:

- Prices. The rate card (`packages/domain/src/rate-card.ts:44-52`) has no row for either full name, but the runner's cost comes from the runtime's own `costUsd` (`run.ts:400`), not from a lookup by this name.
- The tests. `run.test.ts` asserts through the constants (`:332`, `:1182`). The `'sonnet'` and `'haiku'` literals in `allure.test.ts:74`, `translation.test.ts:323` and elsewhere are fixtures and never compared with the constants.

### All of it is unit-checked

`pnpm test` covers everything here, and no integration test is needed.
