**Design note for #2022**

The ticket already says what to build. This note pins down one detail that decides the byte-for-byte edge, "no `usage` → the record is what it is today, to the byte".

- **Put `usage` last in both objects, and add it only through the same conditional spread.** The conditional is `...(got.usage === undefined ? {} : { usage: got.usage })`, as in `packages/verify/src/run.ts:434`.
  - In `recordOf` (`apps/cli/src/evals/ask.ts:114-115`), it goes after `callId`.
  - In the summary's record (`apps/cli/src/evals/run.ts:1300-1303`), it goes after `unpriced`.
  - A record with no `usage` then comes out of `JSON.stringify` exactly as it does today, and no existing key moves.
- **The call cut short needs no code of its own.** Its record is built by `recordOf({ answer: null, costUsd: null, failure: 'interrupted' }, callId)` (`ask.ts:151-154`). That object has no `usage`, so the spread leaves the key out. The test in Done when only has to assert that the key is absent.
- **Retries are already one record per attempt.** `ask.ts` writes one record per call under its own `call-<n>.json`, with `n` from `state.calls`. The summary loop writes `summary-${n}.json` inside `for (const n of [1, 2])` (`run.ts:1289-1303`). Each record is built from that attempt's own `got`, so a test with two attempts carrying different `usage` values covers the retry edge with no further change.
- Leave the value as the runtime gave it. Do not type-narrow `unknown` or add a schema for it.
