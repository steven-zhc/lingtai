The grep is the full list of places to change, not the ticket's line numbers. Several of those numbers have moved, so work from this command:

    grep -rn 'ai\.nextloom' apps packages --include='*.ts'

Today it finds 16 lines:

- **Source:** `apps/cli/src/service.ts:140` and `:144`.
- **`board.test.ts`:** lines `120, 211, 248, 268, 331`. The kickstart assertion is at `:331` now; the ticket says `:327`.
- **`board-cli.test.ts`:** line `34`.
- **`service-status.test.ts`:** lines `19, 24, 40, 88, 105, 110, 153, 159, 168`. The ticket gives `18, 23, 39, 87, 104, 109` for the first six, and the answer adds the last three.

Change each of these with a literal search-and-replace of the label. Don't refactor the tests to import the constants. `service-status.test.ts:153,159` compare whole rendered lines such as `'  via         launchctl, gui/501/ai.nextloom.lingtai.daemon'`, so keep the column spacing exactly as it is.

`service-status.test.ts:88` and `:168` pair `systemctl --user` with a launchd target: `'systemctl --user, gui/501/ai.nextloom.lingtai.daemon'`. That is a fixture that mixes a manager with a target, not something the code does. Change only the label in these two lines and leave the systemd unit constants at `service.ts:141,145` alone.

The comment at `service.ts:139` currently says *"Unchanged from `scripts/launchd.sh`, so the agent it installed is the one this replaces."* Replace it with one that gives the decision without any history, along the lines of: the label is Lingtai's own, and a plist left under an earlier name is not looked for (#1733). Don't write the old label into the comment, because the grep has to come back empty and a comment counts.

None of the edges in the checklist apply. A machine with the old plist still loaded is out of scope: its owner unloads it by hand. No ADR is affected.

For checking: these are all unit tests, so `pnpm test` and `pnpm typecheck` cover the change. `apps/cli/integration/service.test.ts` and `restart.test.ts` build their expectations from the constants, so they need no edit and nobody needs to run them. Run `pnpm test` as `HOME=/nonexistent pnpm test`, because these tests build plist paths under a home directory. Last, run the grep above and confirm it prints nothing.
