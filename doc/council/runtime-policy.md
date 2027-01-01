# Council runtime, message transport and Fleet placement

The Council's roles are permanent logical identities. Its tasks are
short-lived executions; a role's default model or host is a preference,
not its identity. Keep the human control room stable while placing
independent sessions on suitable resources.

## Control room

Orca 1.4.327 currently has a group named `lingtai-council` containing all
eight profiles, with replies defaulting to the Chair. A fresh Chair side
chat is the preferred formal entry point for each distinct design topic;
the group is optional for shared discussion. Continue the same meeting
record for follow-ups, corrections and approvals.
Do not broadcast independent design tasks with `@everyone`; do not post
proposals into the shared group before blind reviews are frozen.

## Scoped voice-outline bypass

The owner's Claude Code plugin `voice-outline` is installed under
`~/.claude/skills/voice-outline/`. Its `hooks/register.ts` registers
`prompt.submit`, treats composer, bridge and SDK input as potentially
spoken, and processes long messages (at least 120 characters). It has an
existing explicit bypass:

```ts
const BYPASS = /^\s*(原话|raw)\s*[:：]/i
```

For each **machine-generated Council message**, put `raw:` at the very
start of the actual text body, not just in the subject, and preserve the
original packet after it. The 2026-12-29 smoke test established that this
alone does not bypass the hook: Orca prepends a From/Subject envelope, so
the existing anchored raw marker fails. The prepared hook patch and tests
are in [runtime/voice-outline](runtime/voice-outline/README.md). The patch
recognizes a framed Orca SDK orchestration message and forwards it unchanged;
it does not treat all SDK input as automated. V2 failed on mail
preceded by Orca-generated context during #938. V3 also recognizes
version-matched context refresh and item-reminder preambles, while still
requiring a complete SDK mail frame and trailer. V3 passed 30 native
regression tests and 35 local mocked behavior tests (expanded suite).
The owner installed V3 on Studio; the live hash matches. A fresh ordinary
Claude chat kept its outline confirmation, and a new Chair Council
received remote proposal, queued concurrent completion, local review
with actual SOUL/MEMORY refresh and remote revision review callbacks
without manual confirmation. See the [V3 live validation record](2026-12-30-voice-outline-v3-validation/record.md).
Install and validate it on each other applicable host before relying on
unattended message delivery. For human messages, keep the existing voice
outline behavior; a human can choose the same explicit bypass when wanted.
Do not disable the plugin, change its global settings or broaden any
permission just to avoid the formatting question.

Example packet body:

```text
raw: Review the anonymous proposal P-01 independently.

Stage: blind review
Input: [frozen, anonymous evidence and proposal packet]
Deliverable: review following the common rubric
Do not edit source code or publish anything.
```

Send that text through Orca's supported API, for example
`orca orchestration send --to bot:<verified-name> --chat new --type question --subject '<title>' --body-file <packet-file>`.
For a supervised worker, use the actual verified `worker-start --spec-file`
mechanism with a similarly prefixed task body. Replies to the coordinator
must also prefix machine-generated bodies. If the plugin does not run at
all, the marker may reach an agent as text; the shared prompt tells the
agent to treat it only as a transport marker.

This does **not** bypass Claude Code permission/security prompts, Orca
decision gates, or design/publication approvals. Do not auto-answer
unrelated human prompts. If an internal task still stops on the outline
confirmation, record the exact route, input origin if exposed, and
observed behavior. Do not repeatedly resend it.

Validation: in a fresh disposable test, send a harmless prepared message
longer than 120 characters from a coordinator to a Council bot with
`raw:` prefixed. Observe the receiving agent actually begin work without
the voice-outline question. Test a reply similarly. Check that ordinary
human voice input without the prefix still receives its normal formatting
confirmation. The original smoke test failed. The V1 live mail round trip worked but ordinary human SDK confirmation
regressed because the native hook runtime had no Node process global.
V2 passed all 18 native tests and live local question/status round-trip
and ordinary human SDK confirmation on 2026-12-30. See the
[V2 test record](2026-12-30-voice-outline-v2-validation/record.md).
Plain local/remote worker callbacks passed in the Fleet smoke test, but
the real #938 meeting revealed the preamble regression; one callback
required manual release. V3 must pass the live prefixed/queued worker
callback test and a normal human input test before claiming unattended
Council transport.

## Role preferences (proposed starting assignments)

Models below are capabilities/preferences, not claims that specific IDs
are configured on every machine. Inspect the installed agent and model
lists on the execution host before setting or launching anything. Keep
the current profile when an alternative is unavailable; record the
fallback rather than silently selecting an unknown model.

| Role | Preferred agent/model class | Rationale |
| --- | --- | --- |
| Chair | Claude Code, Opus 5.6 (existing), medium or high | Stable orchestration and synthesis |
| Product | Claude Code, available Sonnet-class model | Requirements clarity, efficient iterations |
| Architect | Codex, strong reasoning model, high | Independent technical reasoning |
| Reliability | Claude Opus or Codex; prefer different model family from proposer | Independent failure analysis |
| Pragmatic | Codex, capable medium-effort coding model | Concrete implementation and feasibility |
| Contrarian | Antigravity, available distinct Gemini-family model; otherwise independent alternative | Reduce shared-model assumptions |
| Ticket Planner | Claude Code, available Sonnet-class model | Structured issue drafting, economical |
| Ticket Auditor | Codex, strong reasoning model | Cold independent audit of planner |

Claude Code, Codex and Antigravity were visible as installed on Local Mac.
Exact provider models, authentication/quotas and availability on remote
machines must be discovered, not guessed. Use the verified command
`orca agent models --agent <agent>` with the appropriate execution-host
selector. Orca's `bot set --bot <name> --agent <agent> --model <id>
--effort <level>` changes a profile's future defaults. A supervised
worker can select its own `--agent`, verified `--model` and `--effort`
at dispatch time. Never override a user-selected model or provider without
the user's authorization; keep a valid supported fallback only when allowed.

For independent review prefer a different model family than the proposer,
not merely a different persona, when the available qualified runtimes
make that possible. A fresh review context remains mandatory either way.

## Dynamic Fleet placement

Keep the Chair/control room on its existing host unless the user requests
moving it. Put expensive independent executions where the Fleet has
headroom. The Orca UI offers a Computer setting per bot; a fixed bot
computer and per-task worker placement are different mechanisms. Use
registered expert bots for role identity and separate supervised workers
when dynamic per-task placement is needed. Do not assume a bot can migrate
in mid-chat or that moving a role changes the execution host of an already
running worker.

The installed CLI supports `orca host list --json`, remote project
setup discovery and `orca orchestration worker-start --on <server>`.
Follow the installed orchestration placement-and-remote guide. The
selected host must be treated as explicitly chosen by the Chair under the
user's Fleet placement policy, subject to any user pinning and Orca's
verified capabilities; if the CLI/skill requires a human choice, ask once
rather than bypassing it. Never ignore an explicit host pin or retry on
another host after an uncertain dispatch.

### Eligibility and ranking

1. Start from reachable, compatible, authorized Fleet hosts. Use
   `orca host list --json`, then
   `orca project setups --environment local --json` and the equivalent
   per-server query. For a code-grounded task verify the project setup is
   ready, exact target checkout/revision is usable, the required agent is
   installed, and the model is available/authenticated. A host incapable
   of the task is ineligible, however idle it is.
2. Read current CPU, available memory or memory pressure, swap pressure
   and existing workload from Fleet Monitor or the verified runtime
   command `orca diagnostics memory --environment <host> --json` (repeat
   for `local`, `Foundry`, and `Harbor`). That command returned host
   memory and existing workspace CPU data on all three hosts in the
   2026-12-30 smoke test. Supplement missing host CPU/health metrics with
   read-only OS measurements through the verified Orca host shell; do not
   assume a workspace's CPU usage is total host utilization. Re-sample
   before dispatch and when another worker finishes. Do not compare unlike
   percentages (e.g. memory pressure vs. memory used) as equal measures.
   Record metric source and observation time; stale/unavailable data is
   unknown. Prefer healthy memory headroom over low CPU alone.
3. Avoid new expensive workers on a host reporting memory strain,
   aggressive swap or saturated CPU. Among healthy eligible candidates
   prefer the highest memory headroom and lowest current CPU/worker load;
   consider model/provider availability and quota, not just machine speed.
   Account for tasks just dispatched in the same round before placing the
   next task so simultaneous launches do not all pick one host.
4. If only one eligible host is available, use it when healthy and within
   policy; if all eligible hosts are strained or telemetry is unavailable,
   use a smaller/sequential run or ask the user, rather than claiming
   an optimal placement. Start only the experts the route requires.
5. Record selected host, role, runtime, model, effort, snapshot evidence
   and rationale in the meeting's `council.md`. Verify actual launch
   receipts and results; mark unknowns and failures honestly.

Observed snapshot on 2026-12-29 from Fleet Monitor: Studio was strained
with about 88–89% of 16 GB RAM used, swap around 9 GB, and a macOS memory
pressure warning. Foundry and Harbor were healthy, with CPU estimates
around 13%; Foundry showed memory pressure 13% and Harbor memory usage
31%. These are unlike metrics and not durable routing inputs. At that
moment Foundry and Harbor were better candidates than Studio for new
heavy workers **if** their project and model eligibility checked out.

The owner authorized automatic per-task host selection on 2026-12-30.
Studio, Foundry and Harbor now have ready registrations of the same
GitHub project. The [Fleet smoke test](2026-12-30-fleet-smoke-test/record.md)
records their real repo IDs, supported model catalogs, sampled resource
measurements and execution receipts. Keep Studio as the control room;
Foundry and Harbor are candidates for Codex workers, not permanently
assigned roles. At validation time Foundry did not expose a usable Claude
model catalog and Harbor did not have Claude installed. For example,
Architect's requested `gpt-6.3-astra` was available on Harbor but not
Foundry; select an eligible host rather than silently downgrading the model.
If the required role's provider cannot run remotely, leave it on the
eligible host or ask about a different provider when necessary. A remote
worker must use a fresh worktree grounded on the verified published
revision, not assume a host's existing `main` checkout has the same HEAD.

### Remote evidence and output

The Council meeting directory contains uncommitted local files; another
machine's checkout does not magically contain them. For remote workers
send an explicitly frozen packet with the task (`--spec-file` is read on
the coordinator machine), and record the intended repository revision.
If code differs or evidence is missing, the worker must report it.
Do not push branches, overwrite remote files, or expose credentials merely
to move the discussion. Require the remote result to return through Orca,
then have the Chair write the expert's delivered text unchanged into its
unique canonical output file and record provenance/digest. Reviewers
receive the anonymous packet, never the author's unrestricted transcript.

Cross-computer bot messaging: the owner explicitly authorized enabling
"Always allow agents" for Foundry and Harbor on Local Mac, and both
switches were verified on on 2026-12-29. This is permission for agents
on those paired hosts to message local bots, not permission to bypass
Council approvals or perform external writes. Do not expand this permission
to other hosts without authorization. Prefer remote supervised workers with
scoped tasks and returned results; if any additional permission is required,
surface its specific purpose and scope. See the [Fleet smoke test
record](2026-12-30-fleet-smoke-test/record.md) for observed cross-host
worker-to-Chair mail, reply and completion receipts. A supervised worker
is not the same as a registered bot moved to a remote computer; do not
claim the latter has been tested on the basis of the former.

## Meeting workspace lifecycle and discussion preservation

The owner authorized automatic cleanup of future Council-owned disposable
workspaces on 2026-12-30. This is a Chair-scoped permission, not a global
Orca auto-delete setting. The canonical meeting archive is on the control
room in `doc/council/YYYY-MM-DD-<topic>/archive/YYYY-MM-DD/`, outside Git and independent of any worker
worktree. Verify the archive is not located inside any cleanup candidate
(including symlink-resolved paths). It must remain accessible after cleanup.

### Enroll only meeting-owned temporary workspaces

At creation register the exact Orca worktree selector and environment from
the creation/dispatch receipt, actual repo/revision, path, role, run and
worker/session identifiers in `workspaces.md`. Mark whether the workspace
was created exclusively for this meeting; register any new retries too.
Never enroll the root project, a persistent registered bot workspace, a
user workspace, existing unrelated worktrees, or a shared workspace. Never
infer ownership from names, a date, or a folder prefix. Older meetings
without creation provenance are excluded from automatic cleanup.

### Archive before releasing or removing

- Save all material meeting-visible dialogue (owner questions and answers,
  inter-bot dispatches/replies, discussion, delivered outputs, review
  comments, approvals and closure) in `discussion/`, organized by session
  and round. Keep original proposals, reviews, design, approvals, ticket
  plan/audit and publication receipts in their existing versioned paths.
  Preserve original delivered wording and order, timestamp/IDs where
  available, and source identifiers. Record redactions of credentials or
  unrelated/private data; do not capture hidden reasoning, raw unrelated
  logs or personal conversations. Keep author mapping and identity-bearing
  dialogue restricted to the Chair until blind reviews freeze.
- Obtain the actual complete visible meeting transcripts, not merely the
  latest messages or a terminal excerpt; use supported Orca reads/exports
  and paginate to exhaustion. For supervised workers read their transcript
  source (e.g. `orca orchestration worker-read --dispatch <id> --source
  transcript --full --json`, with the returned cursor for further pages);
  verify the installed help and actual coverage. A truncated page, terminal
  fallback, missing source, or unavailable remote host is not proof of
  completeness. Archive before releasing workers when supported because
  release/removal may make session data unavailable. Do not delete native
  chats/threads; Orca may nevertheless stop exposing worker UI history
  after removal, so the readable archive is the durable record.
- Return remote artifacts to the canonical folder, verify files exist and
  content is complete by readback/digest or an equivalent comparison, and
  record provenance and confirmation in `workspaces.md`. A Git commit does
  not verify archive completeness. If any required record is inaccessible or
  cannot be safely preserved, retain its workspace and report the blocker.

### Close, verify, remove, and report

Close only at the workflow's explicit closure conditions, never while
waiting for action from the owner, revising, uncertain or partially
publishing. A dry run is still open if stopped at an unapproved gate.

1. Enumerate the exact recorded workspaces across their actual hosts and
   reconcile with the live Orca inventory (e.g. `orca worktree ps
   --environment HOST --json` and `orca worktree show`). Inspect all
   associated worker/session state, including remote workers and pagination
   (e.g. `orca orchestration worker-list --run RUN --include-remote` and
   `worker-show`). Follow the installed orchestration lifecycle/next
   action. A settled result alone is not proof a session has exited;
   require ended/exited sessions and complete archives before release or
   removal. Never stop a live worker just to clean up.
2. Recheck ownership, cleanliness, absence of uncommitted/untracked/unique
   work or unsynced changes (including ignored files that are not known
   to be disposable/regenerable, and unsaved editor buffers), and
   branch/reference safety on the actual host. If remote state, branch retention, filesystem state or session
   liveness cannot be verified, retain it. Preserve any archive hooks
   required by repo policy; inspect and use the supported mechanism
   where applicable. Never bypass a failed archive hook.
3. Use the supported Orca removal for each safe candidate individually, for
   example `orca worktree rm --worktree SELECTOR --environment HOST --json`
   on a compatible version, only after confirming that it will preserve
   project branches and data. Never request branch deletion or force,
   use bulk cleanup or filesystem deletion, or bypass permissions. If the
   installed operation cannot guarantee safe branch behavior, retain the
   workspace. Do not touch any other workspace or persistent chat.
4. Verify the removal receipt and exact workspace absence on its real host;
   an attempted command is not proof. If the receipt is ambiguous, record
   pending and reconcile before retrying. Write `cleanup.md` with closure
   basis, archive completeness, timestamp, exact candidates and dispositions
   (removed/retained/pending), confirmation/receipts, and reasons. Update
   `council.md` and report archive path and cleanup outcome to the owner.
   No extra approval is needed for these safe enrolled removals; ask only
   if new authority is required, otherwise keep the questionable workspace.
5. After recording those outcomes, make and verify the local topic-record
   commit required by workflow section 8. Report its hash and any archive
   omissions. Obtain separate owner approval before pushing or publishing.

## Rollout

1. Synchronize changed shared and Chair prompts into the existing Orca
   bot profiles using the verified setup procedure; repository edits do
   not mutate their installed `SOUL.md` files by themselves.
2. Install and test the framed-mail hook bypass for bot and worker dispatch,
   including expert replies; leave human voice settings unchanged.
3. Verify model lists and project eligibility on Studio, Foundry and
   Harbor. Confirm the proposed role defaults before changing provider
   settings. Record actual capability results in `orca-setup.md`.
4. Run a Mini dry run with a distinct model/family for proposing and
   reviewing and at least one eligible remote host if available. Record
   actual placement receipts, evidence and output provenance. No real
   design approval, implementation or GitHub publication.
5. Only after this succeeds, test Focused/Full fan-out and cross-host
   recovery. Never remove legitimate approval gates as part of testing
   the voice formatting bypass.
