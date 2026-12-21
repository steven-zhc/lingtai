# Upgrading to 0.17

This page is for a project that is running on 0.16 now. 0.17 adds **acceptance
by ticket**: a ticket's use cases are checked in a browser before it lands.
Leave that off and little changes: three things to do, then a list of what you
will see differ with nothing to do about it. Moving to 0.16 first is on
[its own page](upgrading-to-0.16.md).

What you may have to do, in the order you meet it:

1. On macOS, where `lingtai service` keeps the daemon: remove the old launchd jobs.
2. Approve one new GitHub App permission, **Actions: write**.
3. A recipe that names `file:` writes `ticket:` instead, with the restart in the middle.

Restart onto 0.17 (`lingtai restart "0.17"`) after taking the `file:` action out
of the recipe (the first half of step 3) and before writing `ticket:` or turning
acceptance on. A running daemon holds the code it started with, and a recipe
naming a plugin that daemon does not know is refused every pass. The restart
itself refuses while a recipe does not resolve, and 0.17 does not resolve one
that still names `file:`, so the order matters.

## 1. Remove the old launchd jobs (macOS only)

*Only where `lingtai service` keeps the daemon on macOS.* The jobs are now
labelled `lingtai.daemon` and `lingtai.board`. They were
`ai.nextloom.lingtai.daemon` and `ai.nextloom.lingtai.board`. **Nothing looks for,
warns about or migrates the old ones**, and `lingtai doctor` will not mention
them: left in place, an old job and a new one are two daemons fighting for one
lock. On Linux the systemd unit names did not change, and a machine with no
service has nothing to do here.

With 0.16 still installed, the one command is:

```bash
lingtai service uninstall
```

Then install 0.17 and run `lingtai service install`.

If you have already upgraded, remove the old jobs by hand. First let the old
daemon finish the pass it is in: launchd kills a job twenty seconds after
`bootout`, and a pass can run for up to an hour. `lingtai service shutdown`
cannot do this, because it names the new labels. `lingtai shutdown` asks
whichever daemon holds the lock to finish its pass and exit, but **it only
records the request and returns at once; it does not wait for the daemon to
stop**. So ask, then wait until the daemon is gone, and only then `bootout`:

```bash
lingtai shutdown "removing the old launchd jobs"
lingtai doctor --json | node -e 'const c = JSON.parse(require("fs").readFileSync(0, "utf8")).checks.find((k) => k.name === "daemon: liveness"); console.log(c.detail)'
```

The plain `doctor` view leaves this row out, because it never fails, and the
verbose view puts its status on a line of its own. `--json` carries the whole
row, so the second command prints its detail line. Run it again until that line
says `not running`. While it says
`draining`, the pass is still in flight and `bootout` would cut it off. Only
once it says `not running`:

```bash
launchctl bootout gui/$(id -u)/ai.nextloom.lingtai.daemon
launchctl bootout gui/$(id -u)/ai.nextloom.lingtai.board
rm -f ~/Library/LaunchAgents/ai.nextloom.lingtai.*.plist
lingtai service install
```

`bootout` on a job that is not loaded errors, and that is harmless; `rm -f` on
plists that are not there does nothing. So the block is safe to run again.

**Not tried:** these commands are written from the code (`LAUNCHD_LABEL` and
`BOARD_LAUNCHD_LABEL` in `apps/cli/src/service.ts`), not run on a 0.16
installation, because no machine still has 0.16's service installed.

Done looks like: `launchctl list | grep lingtai` shows `lingtai.daemon` (and
`lingtai.board`) and no `ai.nextloom` line.

## 2. Approve `Actions: write`

*Every project on GitHub.* 0.17 re-runs a red CI's failed jobs and reads their
logs, so the App's permissions list gains **Actions: write**. `lingtai add`
refuses an installation that lacks it, naming it. A project added under 0.16
meets the gap only when its CI goes red, as a `PermissionDenied` naming
`actions`, and the PR then waits on you with that reason.

An installation can only accept what the App already asks for, so the order
matters:

1. Add it to the **App** itself, at `https://github.com/settings/apps/<slug>/permissions`
   (an organisation's App is at
   `https://github.com/organizations/<org>/settings/apps/<slug>/permissions`).
   Set **Actions** to *Read and write*.
2. Accept it on the **installation**: GitHub emails the account that owns it,
   and the installation's settings page shows the request.
3. Confirm it took: the installation's settings page reads *Read and write*
   for Actions, with nothing pending. No command re-checks a repository that is
   already added, so a missing approval shows only when a repository is onboarded
   or a CI goes red. The table of every permission is in
   [GitHub](github.md).

A person using `gh` rather than an App needs nothing beyond the `repo` scope.

## 3. Change `file:` to `ticket:`

A recipe that names a `file:` action must change it. 0.16 accepted `file:`;
0.17 refuses it by name at every step, and the message says to write
`ticket: tickets/{{issue}}`. `lingtai doctor` does not rewrite it. 0.16's setup
never wrote `file:`, so only a hand-written one is affected; if yours has none,
skip this and just restart.

The change comes in two halves, with the restart between them, because neither
version will take the recipe whole. 0.17 does not resolve a recipe that names
`file:`, doctor reports that as a failure, and `lingtai restart` refuses on it
before it drains anything. The 0.16 daemon, for its part, does not know
`ticket:` and refuses a recipe that names it.

1. Delete the `file:` entry from the recipe.
2. Run `lingtai restart "0.17"`.
3. Write `ticket: tickets/{{issue}}` (or `ticket:` with no value, which is that
   default) after the action that drafts the design.

Done looks like: `lingtai doctor` has no failure for the project's recipe.

## What changes with nothing to do

- **A project's own commands run outside the sandbox.** Every `run:`, the base
  check and an acceptance environment's `setup`, `start` and `reset` run on the
  host. Their environment did not change: a 0.16 `run:` already got only
  `PATH HOME TMPDIR LANG USER LOGNAME` and the names it declared. What you gain
  is that tests can start a database on a local port. What the sandbox does not
  cover is in [Safety](safety.md#what-the-sandbox-does-not-cover).
- **A red CI is no longer only yours.** Lingtai re-runs it once; green is
  *flaky*. Still red, it opens a `lingtai:pr-fix` ticket with the failure in its
  body, at most two for a PR. See
  [when CI is red](team.md#when-ci-is-red).
- **A ticket that lands leaves `tickets/<n>/` in the project.** `TICKET.md` is
  written into the merge commit, and `design.md` beside it where a `ticket:`
  action keeps the design. The folder is the one the recipe's `ticket:` names, and
  `tickets/<n>` where it names none, so a 0.16 recipe gets it too.
  `ticket: <other path>/{{issue}}` moves it. Two costs: the summary is **one small
  model call on every landing**, billed as spend, acceptance or not; and a landing
  whose facts cannot be read **does not happen** that visit, and the next visit
  to `merge` tries again.
- **`lingtai:spec` and `lingtai:brief` labels appear only where the recipe has a
  `verify:` block.** With none, `admit` is what it was and nothing is labelled.
- **New judge reasons, one retired.** A `when:` at `proposed:` may now name
  `acceptance-red`, `environment`, `already-done`, `base-moved` and others. `when:
  nothing-produced` is refused by name, so a recipe that names it does not resolve.

## After upgrading

```bash
lingtai doctor            # the daemon current, the Chromium row, no project INVALID
lingtai status <project>
```

## Turning acceptance on (optional)

You need nothing here to stay on 0.17. To check each ticket's use cases in a
browser: `lingtai verify install`, `lingtai verify init`, and `lingtai seed
write` for each kind of data a use case starts from. Then, in the recipe,
`acceptance: claude-code` at `implement:` (it is refused at `design`),
`verify: <name>` last at `build:`, and `judge: claude-code` with `when:
acceptance-red` at `proposed:`. `verify.cases`, `verify.scripts` and an
environment's `seed:` are refused by name; only someone who followed the 0.17
development branch has them.

The chapters are [Acceptance](acceptance.md) and [Seeds](seeds.md); the plugins
are [`verify:`](plugins/verify.md) and [`acceptance:`](plugins/acceptance.md).
