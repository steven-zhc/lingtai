## Design note: #1739, sign and verify the macOS hook in the release

### The decision the ticket leaves open: how the test turns red

The ticket wants the hook test to go red when the signing step is removed, the way the CLI test does at `build.test.ts:191`. **On bun 1.4.5, `codesign --verify --strict` cannot do that.** I compiled `packages/hook/src/lingtai-hook.ts` on this machine (bun 1.4.5, macOS 27.2) into a temp directory, using the exact arguments from `build.ts:67`:

```
unsigned bun output:   codesign --verify --strict → 0
                       codesign -dv → flags=0x20002(adhoc,linker-signed)
after --sign - --force: codesign -dv → flags=0x2(adhoc)
```

The bump to 1.4.5 is what makes the file verify. If someone drops the `codesign` step from `build.ts`, `codesignVerify` (`build.test.ts:374`–`375`, `spawnSync('codesign', ['--verify', '--strict', file])`) still passes, and the "removing it turns it red" checkbox cannot be met.

So the test asserts two things about `first/packages/hook/bin/lingtai-hook`, both inside `it.runIf(process.platform === 'darwin')`:

1. `codesignVerify(hook).status` is `0`. This is the ticket's assertion and it catches a broken signature.
2. `codesign -dv` on the hook writes `flags=0x2(adhoc)` to stderr. This says the signature is ours and not the linker's. A file with only bun's signature reads `0x20002(adhoc,linker-signed)`. If `macos-x64` ships a Developer ID signature as the ticket's edge describes, it shows other flags. Either way it is red, on any Mac, without an unsigned copy.

The second assertion does the job `sign: false` does for the CLI at `:191`–`:193`, so `buildRelease` does not need a test-only option. Put a comment over the test the way `:176`–`:184` explains the CLI's: it asserts the signature rather than the run because `:97` gets exit 2 on runners a stock Mac would kill on. Then say why there is a second assertion: on bun ≥ 1.4.5 the linker's own signature verifies, so verifying alone cannot prove the step ran. Leave `:97` in place. It checks that the hook runs, which is a different claim.

### Where the signing goes

- **`buildAttemptAssets` (`build.ts:59`).** Right after the `built.status !== 0` throw at `:73`–`:77`, add `if (process.platform === 'darwin')`: sign, then verify. The check is the same as the CLI's guard at `binary.ts:91`, minus the `sign` flag.
- **A shared helper.** `run()` at `binary.ts:98`–`103` already throws with `${command} ${args} exited ${status}\n${stdout}\n${stderr}`, which is the error the ticket asks for. Move that sign-and-verify pair into one exported function, for example `signAdHoc(file)` in a small `apps/release/src/sign.ts`, and call it from both `buildBinary` and `buildAttemptAssets`. Don't copy it into a second place.
- **Use `--strict` in the build's verify.** The test already holds the CLI to `--strict` (`:188`, through `:375`), so the build should refuse whatever the test would refuse.
- **Spawn errors.** `run()` does not report `result.error`. If `codesign` is missing, the message reads `exited null` with empty output. Add `result.error?.message` the way `build.ts:75` does for bun.

### Things the implementer might worry about, and why they don't apply

- **The layout check at `:137`.** It compares `layout()` (`build.ts:168`–`177`), which returns sorted relative paths from `readdirSync` and `lstatSync` and never reads file contents. Signing cannot change it. The ticket's line that "ad-hoc signatures are deterministic" doesn't matter here. When I re-signed an already-signed copy, the output differed from the original, so no test should start comparing hook bytes.
- **No ADR is contradicted.** This applies `binary.ts:24`–`32` to the hook: *"Signing is not optional on macOS … It asserts the signature rather than the kill because GitHub's macOS runners exec an unsigned binary that a stock Mac would not."*
- **Workflows.** Change the `bun-version: 1.3.6` lines at `release.yml:48` and `integration.yml:76`. Nothing else in either file changes.

### What can be checked before the merge

Only the workflow edit and the typecheck of the helper. `build.test.ts` is in the integration half and runs on `release.yml`'s macOS runners after the merge. `pnpm test` covers none of this, and no unit-level test stands in for it, because the claim is about `codesign`'s output on a real file.

The stand-in is a manual run on this Mac. Compile the hook to a temp directory with the arguments from `build.ts:67`, call the new helper on it, and confirm `codesign -dv` reports `flags=0x2(adhoc)` and `codesign --verify --strict` exits 0. Then confirm the raw bun output reports `linker-signed`, which shows the test's second assertion tells the two files apart. Put the output of that run in the commit or PR body, because CI is the only other witness.
