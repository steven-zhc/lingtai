# #1146: design note for the resumed attempt

**Nothing about the shape changes. Apply the earlier attempt to the new base, then run the full check.**

## Applying it

- `agent/1146` is two commits on `3cc4f4bb`, and `3cc4f4bb` is an ancestor of `HEAD`:
  - `55edb3e6` (`docs(design): the shape for #1146`, which adds `tickets/1146/design.md`)
  - `a62deafd` (the package)
- Cherry-pick `a62deafd`. Take `55edb3e6` only if this pass has not already written its own `tickets/1146/design.md`. If both exist, keep the one already on the new base.
- Since `3cc4f4bb`, `main` has changed none of the files `a62deafd` edits outside `packages/sandbox`. `git diff --stat 3cc4f4bb HEAD` is empty for:
  - `packages/domain/`
  - `pnpm-lock.yaml`
  - `doc/decisions/0101-typescript-packages-effect-unbuilt.md`

  So the ratchet line (`effect-ratchet.test.ts`), the baseline key at `{ "async": 0, "run": 0 }`, the 0101 §6 edit and the lockfile's 61 added lines should apply without conflict. If `pnpm-lock.yaml` conflicts anyway, run `pnpm install` to regenerate it. Do not merge it by hand.

## The one thing on the new base the old attempt never met

`ec17e336` added `erasableSyntaxOnly` to `tsconfig.base.json`, so `tsc` now refuses a constructor parameter property. Node runs the source strip-only (0101 §2) and refuses one when the module is imported.

`a62deafd`'s classes do not use one:
- `SandboxUnavailable`, `SandboxWrapFailed` and `SandboxPolicyRefused` are `Data.TaggedError`.
- `Srt`, `Host`, `SandboxFs` and `Sandbox` are `Context.Service`.

The earlier green typecheck was taken without that flag, though, so `pnpm typecheck` on the new base is the check that counts.

## Check

Run what the `build` step runs:
- `pnpm fmt:check`
- `pnpm lint`
- `pnpm typecheck`
- `HOME=/nonexistent pnpm test`

Expect `apps/cli/unit/triage.test.ts` to be green now: `75a100ad` moved triage's wall onto Effect's clock. If it is still red, the cause is not this diff; rerun it once before reading anything into it.

Run the new package's unit tests explicitly: `pnpm vitest run --project unit packages/sandbox`. They need no config edit, because the root config already globs `{apps,packages}/*/unit/**`.

## Out of scope for this pass

`a62deafd` caches a failed `initialize` for the life of the process (`sandbox.ts`, the `Effect.cached` around `srt.initialize`). Its comment reads: *"a daemon restart is the retry, since a second `initialize` after a failure is not a path srt documents."* The ticket only asks that a failed `initialize` be `SandboxUnavailable`, which this is. Leave it as written. Whether a failed init should ever be retried within a process is a question for S7's `required`, not for this rebase.
