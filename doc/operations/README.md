# Lingtai Operations — Orca

> Unified overview of all Orca bots, groups, runtime roles and their relationships: [Lingtai Orca](../orca/README.md).

**Last recorded status** — Both schedules are paused. See [security follow-up](#security-follow-up-2026-12-31).

Separate from Design Council. Operations discovers work; Council decides
design and approved issues; Lingtai executes. The owner authorized this
setup on 2026-12-31.

| Bot | Canonical Soul | Schedule (America/Chicago) |
|---|---|---|
| lingtai-daily-steward | prompts/daily-steward.md | Every day 08:00 |
| lingtai-improvement-scout | prompts/improvement-scout.md | Monday 09:00; first Monday includes a focused monthly check |

Group: **Lingtai Operations**, containing these two bots only. Default
respondent: Daily Steward if supported; explicitly mention Scout for deep
technical inquiry. Keep scheduled results in the respective bot automation
chat, not an external channel. No automatic Council or GitHub writes.
The bot automation runs on the bot's local host: Studio is the data/control
room. Interactive defaults: Claude Sonnet (Daily) and Claude Opus 5.6 (Scout).
Scheduled overrides: Codex GPT-6.2-Sol Medium (Daily) and Codex
GPT-6.3-Astra Medium (Scout), chosen from the installed catalog to avoid
Claude Voice Outline prompts. Do not change global Voice Outline settings. Reassess
placement only when a host can access the same evidence. Do not create
one worktree per scheduled review.

Install the exact role files as each bot's Soul (not the Council common
prompt). Create native bot automations using the prompts under automations/.
Use a fresh chat for each run. [Daily](automations/daily.md) is read-only.
[Weekly](automations/weekly.md) may also archive a meaningful report in
`doc/reviews/weekly/`. Make no external connector changes. Avoid duplicate active schedules; existing ChatGPT
review tasks are separate and must not be removed without approval.
Test via Orca Run now and inspect the actual run record and report.
Enable only after verifying the schedule/prompt and a safe test or record
any pending validation. A manual run is not proof of a timed firing.

## Installed configuration (2026-12-31)

Created both local bots and the Lingtai Operations group in the Orca UI.
Group contains only these two bots; Daily Steward is the default respondent.
Both bots link to the existing lingtai project. The installed Soul files match
the repository versions byte-for-byte. Orca initially reported both automations active:
**Lingtai Daily Project Brief** at 08:00 daily and **Lingtai Weekly Improvement
Review** on Mondays at 09:00, host local time (Studio CST / America/Chicago).
Fresh conversations; results returned to the corresponding bot's chat;
"Let bot react" off. No recurring project worktree, external delivery,
or permission expansion requested. Authority boundaries are instructions,
not a verified tool-level read-only sandbox.

The manual CLI connection is denied by the current sandbox (EPERM). The
native automation UI showed a separate pre-existing Daily change review
with GitHub connectivity/usage warning; it was left unchanged.
The first manual Daily run with Claude reached the Voice Outline AskUser
gate despite the raw: prefix, so its test question was cancelled and the
agent stopped. Both automation agent overrides were changed to Codex
without changing either interactive Claude default or global Voice Outline.
Manual Daily run #2 and weekly run #1 launched. Follow the run history for
actual final results; testing the UI's manual launch is not proof of a timed
firing. Initial Claude bot greetings also encountered the outline hook and
were left untouched.

## Manual verification results (2026-12-31)

- Daily run #2 completed without the Claude Voice Outline confirmation. The
  report used Studio project state and GitHub results, and recommended checking
  the acceptance 404 and held work without changing issues.
- Weekly run #1 completed without a manual confirmation and archived the first
  baseline at `doc/reviews/weekly/2026-12-27.md` (review period Dec 21–27).
  It recommended correcting the report's repair-cost label and validating
  documentation-site versus Board acceptance reachability. The actual Scout
  runtime displayed GPT-6.3-Astra High despite Medium being selected in setup;
  review the effective effort if usage becomes a concern.
- Daily run #2 reported that shell startup tracing unexpectedly exposed an
  Orca session credential in its tool output. Do not share that run's raw log.
  No credential value is recorded here. Both automation prompts now specify
  non-login execution (`login=false`), disabling shell tracing, and stopping
  if sensitive output appears. Daily run #3 completed; metadata inspection
  found 25 execution references, all explicitly `login=false`, none true or
  unspecified. Its final answer did not report another credential incident.
  This is a prompt-level mitigation, not proof of credential isolation. Review
  the login-shell startup configuration and invalidate the affected credential
  using the supported Orca controls. Weekly run #1 preceded the new guard;
  the shared mitigation was tested by Daily, not by a second full weekly run.
- The next scheduled launches shown by Orca were Dec 31 08:00 and Jan 4 09:00
  CST. At that point neither calendar firing nor the monthly check had been tested.
  Orca's new-bot built-in memory/look-around routines were not modified.
- No issue creation, code commit, or push was requested or performed by this
  setup. Bot read-only boundaries are instructions, not a permission sandbox.

## Security follow-up (2026-12-31)

The next scheduled Daily run fired at 08:00 CST and completed. Its exact run
metadata showed 11/11 explicit non-login commands; no traced-export or Orca
credential-name markers in tool outputs. The original incident was localized to
shell export tracing of `ORCA_BOT_TOOLS_TOKEN`; the exact enabling source remains
unconfirmed. Both Operations schedules were subsequently paused pending
runtime-level hardening, credential incident response, and group-delivery setup.
See [security-and-group-delivery.md](security-and-group-delivery.md) for the tested
Codex flags, limitations, supported group-member-chat routing, and acceptance
checks. This is not yet applied to the running Orca configuration.
