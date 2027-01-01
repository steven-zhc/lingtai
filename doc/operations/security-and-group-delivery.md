# Orca Operations — execution hardening and group delivery

Status: 2026-12-31, investigation and pending runtime configuration. This is a
runbook, not a claim that the changes below have been deployed.

## Incident and evidence

The first Codex daily test emitted Zsh trace records for environment export
commands, including the name `ORCA_BOT_TOOLS_TOKEN`. Do not copy the original
output, shell snapshot, or credential value. No direct `xtrace` activation
was found in the inspected standard Zsh startup files and shell dotfiles. The
first tool invocation omitted `login`; the precise actor that enabled trace
mode has not been identified. Codex 0.180.0 reports `shell_snapshot` enabled.
The incident is consistent with tracing during login/environment snapshot
restoration, but that attribution is not proven.

After the prompt-level `login=false` guard, the third manual daily run completed
with 25/25 explicit non-login commands; the scheduled Dec 31 08:00 CST daily
run completed with 11/11 explicit non-login commands, zero traced-export or
credential-variable-name markers in tool results. Neither result proves global
credential confidentiality. The weekly initial run used the original prompt;
retest it after runtime hardening.

## Runtime controls

For a dedicated Codex launch for an Operations bot, prefer these arguments:

```sh
-c allow_login_shell=false --disable shell_snapshot -c 'shell_environment_policy.exclude=["ORCA_BOT_TOOLS_TOKEN"]'
```

The installed CLI recognizes the feature override (`codex ... features list`
returns `shell_snapshot ... false`). The first setting rejects requests for a
login shell, the second stops legacy shell snapshots, the third removes the
identified credential from the subprocess environment. Preserve existing
shell-environment-policy exclusions if configured; do not replace them blindly.
Do not set `ignore_default_excludes=true`. Check actual effective launch and
command behavior, not just the prompt. For a group member chat, configuration
must apply to the member chat's Codex runtime, not just a fresh scheduled run.

Caution: excluding `ORCA_BOT_TOOLS_TOKEN` may disable shell-based Orca Bot CLI
operations. Daily/weekly research needs GitHub and Lingtai reads, not Orca
orchestration; report posting should be handled by Orca itself. Do **not** apply
the token exclusion to the Council or all Codex agents before checking their
orchestration requirements. Do not change Claude Code Voice Outline. Disabling
login and snapshots can change aliases/PATH; use verified executable paths.

Current workspace sandbox denies direct access to the Orca runtime (EPERM) and
writes to user Codex settings or `.codex` configuration. Use Orca supported
settings or the owner's trusted local terminal; do not bypass this restriction.
If using global Orca agent arguments, obtain owner approval for scope; these are
not a per-bot control. Check whether the native chat runtime honors the args.

The owner should invalidate the incident's affected bot-tools session credential
via supported Orca session controls or vendor guidance, verify revocation, and
restrict original log access. Do not delete logs or revoke other sessions
indiscriminately. Existing logs do not become safe merely by changing startup.

## Group delivery (supported CLI route)

The native automation edit menu currently offers only Home Chat/new runs and
Bot's Chat/Nowhere for delivery. The version-matched Orca guide explicitly says
`--runs-in chat:<id>` accepts a bot's group member chat and posts every run in
that room. This uses the member chat's own agent/model, not fresh-run overrides.

From the owner's authorized local Orca terminal, after runtime safety is confirmed:

1. List the exact automation IDs and member chat IDs. Match the explicit titles
   and the group Lingtai Operations; never use a Council room or guess IDs.

   ```sh
   orca automations list
   orca bot chats --bot lingtai-daily-steward --all
   orca bot chats --bot lingtai-improvement-scout --all
   ```

2. Check that each selected `bot-group-member-...` chat uses Codex (Daily Sol,
   Scout Astra) and has the hardened runtime. If not initialized, start a new
   **no-tool** group smoke conversation first; do not accept Voice Outline or
   silently change Claude defaults. Select the correct model IDs from
   `orca agent models --agent codex` on that host. A group member's agent follows
   its chat, so changing only the automation override cannot enforce Codex.
3. Edit existing automations in place, not create duplicates. Use the verified
   IDs from above (replace the placeholder strings):

   ```sh
   orca automations edit DAILY_AUTOMATION_ID --runs-in chat:DAILY_GROUP_CHAT_ID --results-to chat
   orca automations edit WEEKLY_AUTOMATION_ID --runs-in chat:WEEKLY_GROUP_CHAT_ID --results-to chat
   ```

   Keep `Let bot react` off; group posting should be final-message delivery, not a
   new deliberation or recursive wake. Preserve 08:00 daily and Monday 09:00 CST.
4. Inspect `orca automations show ID --json` locally, avoiding output of unrelated
   data. Run each once, sequentially. Confirm a new report appears in **Lingtai
   Operations**, correct bot identity, no interactive Voice Outline gate, no
   auto-reaction, no ticket mutation, and weekly archive. Verify the actual
   next-run schedule and keep the original automation IDs/history.
5. Validate the two runtime controls and token filtering with a harmless test:
   show only booleans/metadata, never environment values. An omitted `login`
   should default non-login and `login=true` should be refused, without running
   a command. Check shell snapshot is disabled and `ORCA_BOT_TOOLS_TOKEN` is
   absent from the subprocess using a boolean existence check rather than
   printing it. Review only the exact test run's reported trace-marker counts.
   If any expected security control fails, pause the affected automation and
   report the blocker; do not repeat a live credential-bearing test.

Sources: local `orca skills get orca-cli --reference automations`, local
`orca bot chats --help`, `orca automations edit --help`, `codex features list`,
OpenAI Codex config schema and official shell-environment guidance.

## Current deployment state

Both exact Operations automations were paused via native Orca UI on Dec 31
pending runtime hardening. Daily run #4 was a real scheduled firing at 08:00
CST and completed before pause. No agent configuration, credential revocation,
group routing, or new full end-to-end runs have been performed in this follow-up.
The non-Operations schedules and Council were left unchanged. Owner decision on
scope of Orca Codex startup argument changes is pending.
