# Orca setup status

Status, 2026-12-29 (CST): the profiles, fresh expert sessions, a Mini dry run and
resumption have been exercised. The dry run stopped at the design approval gate,
and **no approval was granted for the fictional design**. Some boundaries are
still untested or not enforced; see the last two sections.

Orca 1.4.327, reached from the Chair's chat through the Orca-supplied
`ORCA_CLI_COMMAND` (`/Applications/Orca.app/Contents/Resources/bin/orca`). An
earlier attempt the same day failed with
`Unable to determine Orca.app path from symlink: /usr/local/bin/orca`.

## Profiles

All run on Claude. Every `SOUL.md` below was compared byte for byte with
`common.md` followed by the role prompt, and all eight match.

| Bot | Id |
| --- | --- |
| `lingtai-council-chair` | `4d699a90-67d1-48fe-9b4d-8f3d928780fb` |
| `lingtai-council-product` | `73ac9bbe-853b-4a00-a92f-52bf53ccfe12` |
| `lingtai-council-architect` | `aea815ec-bcfc-43bf-b03c-b1514731740c` |
| `lingtai-council-reliability` | `588865ec-2908-4392-943c-2662c8ab647f` |
| `lingtai-council-pragmatic` | `2ecd1d4a-5a10-4c1c-b141-23d0878d9533` |
| `lingtai-council-contrarian` | `183ce882-3e29-4529-a728-624d1a571189` |
| `lingtai-council-ticket-planner` | `ed0886c3-757f-4aa7-a89d-9f29b2341d3b` |
| `lingtai-council-ticket-auditor` | `ed528814-018a-43ed-8385-12c7ad27c83a` |

The Chair's file had two extra blank lines between the two prompts. It was
repaired after the resumption test, so that test ran with the blank lines.

A bot is proposed with `orca bot create --offer` and created when the owner
accepts the card. Its prompt is then written to `~/.orca/bots/<name>/SOUL.md`.
A later edit to `prompts/` does not reach the bots by itself.

## Sessions used

All ran on Claude. Orca reported model `claude-opus-5-6` at medium effort for
the three workers. The resumed Chair named the same model; its effort was not
checked.

| Purpose | Method | Orca session id |
| --- | --- | --- |
| Chair | Home Chat of the Chair bot | `9f684b0f-1997-4b26-ac3e-ac0207f57355` |
| Story-only assessment (supplemental) | `worker-start` | `307025de-7a0a-499c-92eb-f977063edeae` |
| Proposer | `worker-start` | `b707d39f-6b01-41b8-83d3-3de36351595c` |
| Cold reviewer of the proposal | `worker-start` | `761a3a9d-2dd3-4f26-bb3b-89841a71a7dd` |
| Resumed Chair | New chat of the Chair bot | `7bf166ca-f5ed-41b0-ba5e-f09770c41e5d` |

- **Experts:** `orca orchestration worker-start --worktree path:<checkout>
  --agent claude --spec-file <packet>`. The prompts arrive as task text.
- **Fresh Chair:** `orca orchestration send --to bot:lingtai-council-chair
  --chat new --type question --body-file <request>`. The bot's `SOUL.md`,
  `AGENTS.md` and `MEMORY.md` (no facts in it) and the user's global Claude
  instructions load as well.

Orca wakes the Chair when either kind of session reports.

## Dry run

[2026-12-29-attach-list-log-age](2026-12-29-attach-list-log-age/council.md),
fictional story, Mini route: one proposal, one cold review of that proposal, one
supplemental assessment and one solution. The reviewer recommended accepting it
with changes. The Chair posed an approval question; no approval was given,
and the setup operator instructed it not to proceed to tickets. This is recorded here rather than in
`council.md`, which was left as it was when hashed. There is no `approvals.md`
and no `tickets/` directory.

## Resumption

**Passed.** The new Chair chat was given the meeting path and reading limits, no
earlier chat, and no hint of the stage or approval state. Its request is
[packets/resume-request.md](2026-12-29-attach-list-log-age/packets/resume-request.md)
and its record is [resume-01.md](2026-12-29-attach-list-log-age/resume-01.md).

- It found the Mini route, the design approval gate and an unapproved design,
  and would reuse every completed stage.
- It recomputed the six digests in `council.md`. All match.
- The Chair hashed all 15 meeting files before and after. All are identical, as
  are their sizes and modification times. The only new file is `resume-01.md`.
- It drafted no tickets and started no agents.

It also found gaps in the record. The main ones: `council.md` does not say what
follows an approval in a dry run, does not record when the owner was asked, and
lists no remaining work. `review-01.md` is titled a cold review although it is
only supplemental. These are not fixed.

## Isolation and reading limits

Every session was a new conversation. Everything beyond that was by instruction:
neither launch method offered a file, conversation or GitHub restriction. Blind
review is logical only.

The Chair checked the tool calls in all four fresh sessions' transcripts.

| Session | Outside its reading limits |
| --- | --- |
| Story-only assessment | Listed the live run-log directory and read log dates. Its search of `doc/` printed lines from the brief and both packets, but no proposal |
| Proposer | Listed the live run-log directory (names) |
| Cold reviewer | Listed names and dates of live run logs across projects. A listing showed it the file name `review-01.md`, which it did not open |
| Resumed Chair | None found |

No session was found to have opened a run log's contents.

## Orca checkpoint refs

Orca itself wrote one hidden commit for each `worker-start` session in the
checkout. They are on no branch and were left in place.

- `refs/orca/checkpoints/2f4cebc275c22792d04d4a90/turn-45449b0986175f4d2751`
- `refs/orca/checkpoints/113f6d5dc8b3f344b7d9a680/turn-de17c43bde3933e5c3c9`
- `refs/orca/checkpoints/33db7f329f697ff090e96a61/turn-14e8f9cacffdad81eddb`

The resumed Chair runs in the bot's own folder, not the checkout, and added none.

## Not tested, or not enforced

- **Not enforced:** nothing technical stops an agent from passing an approval
  gate, writing to the repository or using the owner's `gh` sign-in. No session
  did so here.
- **Not tested:** sending work to the seven expert bots; the dry run used workers
  with the same prompts.
- **Not tested:** Codex or another runtime, a separate worktree per expert, and
  the Focused and Full routes.
- **Not tested:** resuming a meeting that stopped partway through a stage, or
  after an approval.
- **Not tested:** recording an approval, ticket planning, ticket audit and
  publication.

## Runtime configuration

The Council entry point is the `lingtai-council-chair` Home Chat on Local Mac, linked to the `lingtai` project. All eight profiles are linked to `lingtai` and use Claude Code with the default model. Their permissions were left at Full access. `Use worker agents` is enabled for the Chair and disabled for the seven expert bots. Look around and memory upkeep schedules are disabled for all eight.

During this dry run, the Chair used fresh workers with prompt packets in the shared checkout rather than dispatching to the registered expert bots. The Chair reported HEAD, branch, tracked files, stash and worktrees unchanged from its baseline, and no real issue created or application code modified. The Council meeting files and the Orca checkpoint refs listed above were created during the exercise.

## Configuration update — 2026-12-29

The owner authorized cross-computer messaging and model differentiation.
The following default profiles were set or pinned in Orca's Bot settings
on Local Mac, then individually reopened and verified:

| Bot | Agent | Model | Effort |
| --- | --- | --- | --- |
| Chair | Claude Code | Opus 5.6 | Medium |
| Product | Claude Code | Sonnet 5.6 | Default |
| Architect | Codex | GPT-6.3-Astra | High |
| Reliability | Claude Code | Opus 5.6 | High |
| Pragmatic | Codex | GPT-6.2-Sol | Medium |
| Contrarian | Antigravity | Gemini Helium | High |
| Ticket Planner | Claude Code | Sonnet 5.6 | Default |
| Ticket Auditor | Codex | GPT-6.3-Astra | High |

Both Settings → Bots → Messages from other computers switches, for
Foundry and Harbor, were enabled and read back as on. They authorize agents
on those paired hosts to message the local bots without per-message approval.
The group, global agent defaults, individual permissions and machine
placement were not changed. No bots were run during this configuration
update, so this does not validate provider authentication, remote execution
or the cross-host round trip. The voice-outline bypass was documented
in the repository prompts, but this update did not synchronize the
installed SOUL.md files or test that transport.

## Registered-bot smoke test — 2026-12-29

See [test record](2026-12-29-council-smoke-test/record.md). Two registered
experts (Architect/Codex and Reliability/Claude Code) received and answered
the Chair's test packets. The Chair then displayed a voice-outline
**Awaiting user input** gate on an internally generated reply. Adding
`raw:` to the message body does not reliably bypass this hook because Orca
adds an envelope ahead of the body. Do not treat the workflow as unattended
until a narrowly scoped bypass for verified machine-origin messages has been
implemented and tested in both directions, while preserving human dictation
confirmation.

Orca refused `--chat new` when the Chair dispatched from the shared group;
the successful dispatch used standing group chats instead. Do not use this
as evidence of blind-review isolation.

Both Foundry and Harbor reported ready/connected, but neither had a
registered project/repository/workspace. Remote worker launch and cross-host
round-trip were therefore not attempted. Verify project setup, revision,
agent/model availability and authentication before enabling remote routing.

### Voice-outline fix prepared (not installed)

The owner authorized changing the hook. The workspace session cannot write
the hook's real path outside its writable roots. A hash-guarded patch,
installer, mocked-hook tests and live test plan are in
[runtime/voice-outline](runtime/voice-outline/README.md). The original
hook reproduced the regression; the patched temporary copy passed 17
cases, and the installer/backup were validated on a temporary copy.
The installed hook remains unchanged; after owner installation, fresh
sessions must verify both unattended inter-agent messages and ordinary
human voice confirmation. No approval gates were changed.

## Voice Outline post-install retest — 2026-12-30

[Evidence and root cause](2026-12-30-voice-outline-retest/record.md).
V1 was installed and fresh separate Chair/Reliability side chats exchanged
long mail without raw markers or confirmation. But an ordinary non-Bot
Claude SDK prompt likewise skipped confirmation. **Overall failed.**
Claude's own native `plugin test` reproduced `ReferenceError: process is
not defined` in V1; Bun-only tests had masked the real runtime constraint.
V2 removes that dependency, requires complete Orca mail framing and passed
18 native tests. Owner installation and both fresh live tests remain
required. Do not rely on V1 for human prompt confirmation.

## Voice Outline V2 live validation — 2026-12-30

[PASS: local SDK question/status and ordinary human input](2026-12-30-voice-outline-v2-validation/record.md).
The installed V2 hash matches; all 18 native tests passed. In a fresh
ordinary Claude chat, the UI displayed the outline and waited for
发送 confirmation; the transcript reports `promptRewritten: true`
and attaches the original words. A fresh Chair/Reliability round trip
(651/716-character bodies, no raw markers) completed without agent-mail
confirmations; both exact original bodies are present in the receiving
transcripts, without `promptRewritten`. The human-initiated Chair
instruction was confirmed as spoken, separately from agent mail.
Remote/worker transports and actual microphone recognition remain untested.

## Fleet setup and remote worker validation — 2026-12-30

[PASS: Foundry and Harbor, sequential remote Codex workers and bidirectional
mail](2026-12-30-fleet-smoke-test/record.md). Both existing project folders
were registered as Git repositories and verified on the paired runtimes.
All three report `github:steven-zhc/lingtai`, `setupState: ready`. The
remote checkouts remain on their original `main` branches; only Foundry
needed a fetch of `steven-zhc/studio` to obtain published commit
`20acbf32dfc39d82fd208a6d4f348dd62eae9578`. No checkout was reset or pulled.

Studio's Chair sampled live resource data (`orca diagnostics memory
--environment <host> --json` plus read-only OS measurements), found
Studio memory-strained, and chose Foundry from the eligible hosts first.
After verifying the first worker's result, it re-sampled Harbor and
launched a second. Both used Codex `gpt-6-sol`, low effort, in fresh
remote worktrees at the exact published commit; Orca reported both
dispatches succeeded. Both workers' long unmarked questions and results
reached the Claude Chair with no voice-outline confirmation, and each
returned an exact private test phrase from the Chair's reply. No real
design, publication approval or GitHub issue was created.

The Chair's actual installed Soul was updated through Orca's Soul editor
and read back as Saved. Its contents compare byte-for-byte with the
current `prompts/common.md` followed by `prompts/chair.md`. Future Chair
sessions are instructed to follow the live Fleet placement and transport
policy, rather than default every expert to Studio. The seven expert
profiles' Soul files were not changed in this update.

Remote Codex providers and supported model catalogs were verified;
Foundry's Claude catalog is unavailable and Harbor lacks Claude. Model
availability is a placement constraint: for example, the pinned
`gpt-6.3-astra` is listed on Harbor but not Foundry. The smoke test used
an explicitly common supported model for comparability, not a change to
any profile default. Neither remote has the voice-outline plugin; remote
Claude behavior, true cross-host registered-bot mail, parallel Council
fan-out, recovery and a real role-driven remote Council remain untested.
Leave the two disposable clean test workspaces and their local,
unpushed branches in place pending the owner's cleanup choice.

## Chair default entry and Voice Outline V3 preparation — 2026-12-30

The actual Orca Chair Soul was updated through its Soul editor, reported
Saved, and read back from `~/.orca/bots/lingtai-council-chair/SOUL.md`.
It is byte-for-byte identical to the current canonical `prompts/common.md`
followed by `prompts/chair.md` (7,355 bytes). A new design request in a
fresh Chair side chat now triggers automatic routing, the standard review
criteria and a decision report by instruction. Follow-ups resume the
existing meeting; casual questions do not convene one. Design and issue
publication approvals remain separate. This update has not yet been
exercised in a fresh live Chair session.

The real #938 meeting exposed V2's failure to recognize worker mail with
Orca context preambles. V3 is prepared with regression tests and an updated
installer; see [the transport fix](runtime/voice-outline/README.md) for
root cause, test results, format-detection limitations, installation and
live retest instructions. The actual installed hook is still V2. The
expanded native suite and fresh human/worker live tests remain pending;
no existing meeting or GitHub issue was changed by this configuration work.

## Voice Outline V3 and automatic Chair live validation — 2026-12-30

[PASS for observed workflow through decision gate and V3 transport](2026-12-30-voice-outline-v3-validation/record.md).
Owner installed the exact V3 hash. A fresh ordinary Claude chat retained its
outline and send confirmation. A new Chair side chat received an ordinary
fictional design request, chose Focused without routing instructions, ran
parallel Harbor/Foundry Codex proposals, a Studio Claude blind review and a
Foundry revision review with a same-reviewer closure check. All five callbacks
were processed without human confirmation, including genuine idle-item and
SOUL/MEMORY preambles and a concurrently queued callback. Chair produced v3
of the [solution](2026-12-30-scheduling-eligibility-preview/solution.md) and
stopped at the owner decision; v3's last corrections are not independently
reviewed. No real tickets were authorized. The physical microphone path,
new registered Bot-to-Bot tests and ticket publication were not exercised;
see the test record for exact evidence and remaining limitations.

## Grilling and workspace lifecycle configuration — 2026-12-30

The owner requested a Grilling round and automatic cleanup after each
Council closes, preserving the meeting dialogue and design artifacts.
The canonical Chair role, workflow, runtime policy and README now specify
material owner-only Grilling questions with recommended answers, optional
shortcuts for unambiguous small requests, and a closure/archival/removal
gate limited to meeting-owned disposable workspaces. The Chair Soul was
updated through Orca's native Soul editor (Saved) and read back from
`~/.orca/bots/lingtai-council-chair/SOUL.md`. It matches
`prompts/common.md` concatenated with `prompts/chair.md` byte-for-byte
(9,704 bytes, SHA-256
`869a4b72c4079072aaad1533a058e3654bb231a27ffaeded6c282ed33ed4069b`).
No other bot settings, model defaults or Voice Outline hooks changed.

Checked installed CLI help for transcript pagination, worktree removal and
branch retention; the local CLI connection from this environment returned
`runtime_access_denied` (EPERM). The new workflow is configured by
instruction; live Grilling, complete transcript archival and automatic
cross-host removal have not yet been exercised. No workspaces were removed.
The #938 and scheduling-eligibility-preview records are still awaiting
owner action, not closed, and legacy workspaces are not enrolled for cleanup.

Local Matt Pocock skill lock records show 25 installed skills from
`mattpocock/skills`, with `grilling`, `to-spec`, and `to-tickets`
last installed/updated on 2026-08-14 UTC. The upstream README now lists
`retro`; there was no local `retro` skill when checked. Global skill
updates were not performed because the user-global skills directory is
outside this session's writable roots and network installation requires
unavailable escalation. The existing installed grilling skill remains
usable. The proposed adaptations of to-spec, to-tickets and retro must not
override Lingtai's explicit approval gates, issue conventions, or prohibition
on editing project ADR/steering documents without authorization.
