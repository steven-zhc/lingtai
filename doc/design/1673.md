# #1673 — the shape

## The decision the ticket leaves open: the parsers are not in `domain`

The ticket puts the helper in `packages/domain/test/`. Only one of the four parsers lives in `domain`, though:

- `ReviewAnswer` is in `packages/domain/src/events.ts:1480`. `normaliseAnswer` is a private function at `packages/actions/src/agent-action.ts:808`. The exported way in to it is `parseFindings` (`agent-action.ts:878`), which runs `normaliseAnswer` on each JSON candidate it parses.
- `parseTriage` is at `packages/conductor/src/triage.ts:392`.
- `causeIn` is at `packages/conductor/src/judge-agent.ts:382`, and `chosenIn` at `judge-agent.ts:306`.

`domain` depends only on `zod` (`packages/domain/package.json:20`). It cannot import `actions` or `conductor`. `conductor` depends on both (`packages/conductor/package.json:59,62`). So split the work this way:

1. **`packages/domain/test/strict-shape.ts`** holds `strictShapeViolations(schema): string[]`. Add it to `packages/domain/package.json`'s `exports` as `"./test/strict-shape"`, beside `./test/events` and the others. `conductor/unit` already imports from `@lingtai/domain/test/*` this way (`packages/conductor/unit/ticket-snapshot-readers.test.ts:2-4`).
2. **`packages/domain/unit/strict-shape.test.ts`** is the helper's own test (the first *Done when* box). It uses hand-written JSON Schema fixtures, and also runs `z.toJSONSchema` on a small zod object with a `.nullable()` field and an `.optional()` one. That way the "nullable is not optional" case is checked against what zod actually generates, not against our own guess of it.
3. **The table goes in a new `packages/domain/src/answer-schemas.ts`**, exported from `packages/domain/src/index.ts`. It can't go in `wait.ts`, because `events.ts` already imports `wait.ts` (`events.ts:47`), and pulling `REVIEW_ANSWER_JSON_SCHEMA` back into `wait.ts` would make a cycle. Suggested shape:
   `export const ANSWER_SCHEMAS = { review: () => REVIEW_ANSWER_JSON_SCHEMA, triage: () => TRIAGE_ANSWER_JSON_SCHEMA, findingsJudge: () => JUDGE_ANSWER_JSON_SCHEMA, routeJudge: (offer: readonly string[]) => judgeRouteJsonSchemaFor(offer) } as const`.
   Each entry is a function so the route judge, which is built per call (`wait.ts:1294-1298`), has the same form as the other three.
4. **`packages/conductor/unit/answer-schemas.test.ts`** is the one table-driven test. It holds a record of `{ schema, sample, parse }` cases, typed `satisfies Record<keyof typeof ANSWER_SCHEMAS, …>`. A schema added to the domain table with no sample and parser here then fails `pnpm typecheck`. That is the mechanism that makes a new schema join the test, which is the ticket's "why it stayed hidden". For each case the test asserts `strictShapeViolations(schema)` is `[]`, then that the parser accepts the sample.

Each sample goes through the same parser call Lingtai makes at run time:

- **review**: `ReviewAnswer.parse(sample)` and `parseFindings(JSON.stringify(sample))`. Assert `parsed: true` **and** the same number of findings. `normaliseAnswer` silently drops a finding with an empty `claim` or `failureScenario` (`agent-action.ts:815`), so `parsed: true` alone would pass a sample the parser threw away.
- **triage**: `parseTriage(JSON.stringify(unwrapTriageEnvelope(sample)), { kind: 'bug' })`. That is exactly the call at `apps/cli/src/triage.ts:1549-1552`. Use the `answer` branch with a cause that carries no plan (`FixableLines`), and assert the reply's kind is not `refused`. A plan is refused when `kind` is null (`triage.ts:386-390`), and a `TicketTooBig` sample would only test that rule.
- **findings judge**: `causeIn(null, sample)`. Assert it returns `{ cause }`, not `{ refused }` and not `null`. The structured path is `judge-agent.ts:388-392`.
- **route judge**: `chosenIn(null, offer, sample)`, once with two destinations (`['implement', 'claim']`) and once with one. Assert it returns `{ next }`, not `{ refused }`. The structured path is `judge-agent.ts:314-317`.

## The walker

- Do **not** resolve `$ref`. Walk `$defs` as one more place where schemas live, and recurse into `properties`, `items`, `anyOf`, `oneOf` and every `$defs` entry. Any object reachable through a `$ref` sits in `$defs`, so this visits it without a cycle guard. zod's recursive `$ref: "#"` stops being a problem.
- A node is an object when `type === 'object'` or it has `properties`. That is the same test the existing walker in `judge-answer-schema.test.ts:11-19` uses. For each one, report a path-tagged string when `additionalProperties !== false`, and one per key of `properties` missing from `required`.
- A property whose schema is an `anyOf` containing `{type: 'null'}` is judged only by whether it is in `required`. Being nullable never makes it a violation. This is the strict shape `events.ts:1469-1478` asks for: *"`about` is required but nullable rather than optional — a decision, not a quirk"*.
- At the root, report a violation if `type !== 'object'`. A forced tool call needs an object there (`wait.ts:1246-1249`: *"a forced tool call needs an object at the root, so this is an envelope"*).
- Return strings like `$defs.X.properties.y: not in required`, so a red test says where the problem is, not just that something is wrong.

## What moves out of the four existing tests

Only the strictness checks move. The assertions about meaning stay where they are: severity's ladder, the seven causes, `maxLength`, `about`'s enum, and no `oneOf` on the route judge (`judge-route-schema.test.ts:15`, which is a Codex constraint, not a strict-shape one).

- `review-answer.test.ts:27-29` and `:46-48`, the hand-written `additionalProperties` checks, are deleted. The two `required` length checks at `:23-26` and `:38-44` stay: they pin *which* keys are required, which the walker does not.
- `judge-answer-schema.test.ts`'s `objectsIn` and its *"additionalProperties false and every property required"* case (`:11-33`) are deleted. This is the copy the ticket is about, and it already exists.
- `judge-route-schema.test.ts:14-15`, the `additionalProperties`/`required` lines, are deleted.
- `triage-answer-schema.test.ts` asserts no `additionalProperties` today. Only its root `type === 'object'` check (`:17`) goes. The table test now covers triage's strictness, which nothing tested before.

The "no `$schema`" assertions stay in each file. They are about how each schema is generated, not about strict mode.

## Edges

- **A schema sent to a runtime that is not in `ANSWER_SCHEMAS`**: nothing catches it automatically. The two places that send one today are `agent-action.ts:1131` and `conduct.ts:3850-3851`, plus `apps/cli/src/triage.ts:1495`. Put a one-line comment at each pointing at `answer-schemas.ts`, so whoever adds a fourth call site sees the table.
- **Read fails, restart, two passes, pause, retry**: does not apply. This is all pure unit code with no IO, and nothing is added to `effect-ratchet.baseline.json`.
- **Cost to later tickets**: only a change to one of the four zod schemas, or to its parser, touches this test, and that is the point of it.

## Check

`pnpm typecheck` covers the `satisfies` link between the two packages. `HOME=/nonexistent pnpm test` covers both new tests. Nothing here needs `pnpm test:integration`.
