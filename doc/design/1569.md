# #1569: shape

The ticket already describes the change: four strings, plus a `fix` field on two rows. This note covers only what the ticket doesn't say.

## Where the classic sentence's wording is fixed

`apps/cli/src/doctor.ts:3519` doesn't use `CLASSIC_COPILOT_TOKEN_SENTENCE` exactly as written. It rewrites the start:

```ts
detail: `${CLASSIC_COPILOT_TOKEN_SENTENCE.replace(/^the Copilot token is /, 'the value is ')}`,
```

If the new sentence doesn't begin with `the Copilot token is `, that `replace` does nothing, and nothing reports it. The doctor row would then show the run-refusal wording instead of its own, and `doctor-copilot-token.test.ts:19-24` would still pass, because it only checks for `classic`, `ghp_` and `Copilot ignores`.

So "lead with `lingtai token copilot`" means **the first remedy after the colon**. It does not mean the first words of the sentence. Keep the opening clause exactly, `the Copilot token is a classic token (it begins \`ghp_\`), which Copilot ignores:`, and put the change after the colon. For example: run `lingtai token copilot` with a fine-grained token with Copilot Requests, or set `copilot.github_token` in ~/.lingtai/config.yml or export LINGTAI_COPILOT_GITHUB_TOKEN.

`NO_COPILOT_TOKEN_SENTENCE` has the same kind of constraint. Its opening, `a sandboxed Copilot run needs a fine-grained token`, has to stay because `doc/agents.md:47` quotes it, as the ticket's Edges section says. The command goes after the colon, before the `set … or export …` clause. That clause stays word for word, so `doctor-copilot-token.test.ts:42` still passes.

Add a test that the doctor's classic detail starts with `the value is `. The `replace` is the only place this prefix is enforced, and no test checks it today.

## A classic token held in the variable

The sentences don't need a special case for this. `copilotGithubToken` reads `LINGTAI_COPILOT_GITHUB_TOKEN` before the file (`packages/env/src/index.ts:292`, *"`LINGTAI_COPILOT_GITHUB_TOKEN` first, then `copilot.github_token` in the machine file"*). So a classic `ghp_` token in the variable still wins after `lingtai token copilot` writes a good one to the file.

The command already handles this:
- Before asking for a token it says *"a token is set in this process's environment (LINGTAI_COPILOT_GITHUB_TOKEN), which a run reads first"* (`apps/cli/src/copilot-token.ts:53-54`).
- After saving it logs `copilotEnvironmentWinsSentence` (`copilot-token.ts:75`).

Pointing to the command is therefore enough, even in this case. Don't add wording about which source wins to either sentence.

## The `-32000` detail in `acp.ts`

Edit `packages/agent/src/acp.ts:699` as its own string, and don't build it from `CLASSIC_COPILOT_TOKEN_SENTENCE`. This error says Copilot **refused** a token whose shape had already passed the check. That most likely means a fine-grained token missing the permission, or an expired one, so the classic sentence would describe the wrong cause.

Lead with `run \`lingtai token copilot\` with a fine-grained token with Copilot Requests`. Keep `copilot.github_token` as the second way and the `(a classic \`ghp_\` token is ignored)` aside. No unit test covers this string today (a grep for `refused its token` finds only the source line). Don't open the ACP harness just to test it; it is in the same package as the constants, and the `Done when` asks only that it names the command.

## The `ok` row

Leave `doctor.ts:3530` inline; don't change it to reuse `NO_COPILOT_TOKEN_SENTENCE`. That sentence begins "a sandboxed Copilot run needs…", which is false on this row, because the row is `ok` exactly when no sandboxed project names copilot. Reword it to `not set — \`lingtai token copilot\` makes one …`, keep `copilot.github_token` in it (the test at `doctor-copilot-token.test.ts:35`), and set no `fix`, as the ticket says.

## Where the no-value test goes

Put it in `packages/agent/unit/copilot-sandbox.test.ts`, which already imports both constants (line 12). It should check the two constants and nothing else: neither matches `/github_pat_\w/`.

The literal `github_pat_…` with an ellipsis already appears in the command's prompt (`copilot-token.ts:64`). If someone copies that text into a sentence later, the test should stay green, so match a word character after the underscore and not the bare prefix.

Assert the `fix` and `nextOf` behaviour in `apps/cli/unit/doctor-copilot-token.test.ts`, beside the existing unset and classic cases. `nextOf` is exported (`doctor.ts:4680`), and it returns the first line of the first `fix` it finds.

## Checks

All of this is covered by unit tests. Nothing here needs `pnpm test:integration`.
