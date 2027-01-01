# Lingtai Council — Orca setup and operating guide

> Unified overview of all Orca bots, groups, runtime roles and their relationships: [Lingtai Orca](../orca/README.md).

This is the entry point for **Sky Dive (the setup operator)** and for the
human running a Council. It defines the Council, not a claimed installation
in Orca. The repository owns the prompts and workflow; Orca is the agent host.

## 1. Setup operator: discover the installed Orca first

1. Work in the Lingtai repository and read `CLAUDE.md` in full. Preserve
   existing changes. Do not commit, push, open issues or start implementation
   tickets as part of this setup.
2. Read `workflow.md`, `runtime-policy.md` and every prompt under `prompts/`.
3. Discover the version-matched Orca CLI guide using the Orca CLI skill:
   select the executable prescribed by that skill, then run
   `<selected executable> skills get orca-cli`. Do not use the placeholder
   literally. On macOS the usual executable is `orca`; an Orca-provided
   `ORCA_CLI_COMMAND` takes precedence.
4. Confirm which installed Orca capabilities actually exist for creating
   agents/sessions, supplying a prompt, passing work between agents,
   selecting a repository/worktree or folder context, reading results,
   and limiting access. Inspect the command's help or the Orca interface
   when the installed guide directs you to it. Do not assume there is a
   native "Council", custom-agent registry, or workflow DSL.
5. If the CLI cannot be reached, stop Orca provisioning and report the exact
   error. Do not claim setup succeeded. At the time of writing the attempted
   command returned:
   `Unable to determine Orca.app path from symlink: /usr/local/bin/orca`.
   The prompts below are usable independently of resolving that host error.

## 2. Create the logical Bots

Register reusable agent profiles if this Orca version supports them.
Otherwise, use the installed mechanism to start fresh agent sessions on
demand, with the same prompts. Do not leave eight expensive agents running.

Each bot's initial instruction is the **complete contents of the named role
prompt plus the complete contents of `prompts/common.md`**. The two files
are the canonical prompt, not examples. Append the meeting brief, stage,
role-specific task and permitted input/output paths at dispatch time.

| Agent/profile id | Purpose | Prompt | Lifetime |
| --- | --- | --- | --- |
| `lingtai-council-chair` | Route, coordinate, synthesize, ask for approval | [chair](prompts/chair.md) | One per meeting, resumable |
| `lingtai-council-product` | User problem, outcomes, use cases | [product](prompts/product.md) | On demand |
| `lingtai-council-architect` | Domain, state, architecture | [architect](prompts/architect.md) | On demand |
| `lingtai-council-reliability` | Failure, concurrency, consistency, testing | [reliability](prompts/reliability.md) | On demand |
| `lingtai-council-pragmatic` | Smallest landable implementation | [pragmatic](prompts/pragmatic.md) | On demand |
| `lingtai-council-contrarian` | First-principles alternative and critique | [contrarian](prompts/contrarian.md) | On demand |
| `lingtai-council-ticket-planner` | Approved design to issues | [ticket-planner](prompts/ticket-planner.md) | After design approval |
| `lingtai-council-ticket-auditor` | Independent ticket-plan check | [ticket-auditor](prompts/ticket-auditor.md) | After planning |

Prefer distinct, capable runtimes/models across the expert pool where
available. Do not require a specific provider or model that was not
configured by the operator. A single runtime with independent fresh sessions
is valid, but note correlated model bias in the meeting record. If Orca
accepts a system prompt and task separately, use the common and role prompts
as the durable instruction, and the meeting packet as the task.

Set workspace context to this repository. Experts are read-only with respect
to the repository except for their allocated meeting-output files. The Chair
may create meeting directories and manage meeting files. No role may modify
application code during Council. GitHub access is read-only until explicit
publication approval; use a separately authorized publishing step rather
than passing write credentials to experts.

Use separate worktree/folder contexts where supported and useful, but do not
create a permanent worktree per persona. In particular, a clean reviewer
must get only the necessary evidence and anonymous proposal packets, not the
author's session transcript. See the isolation limits in the workflow.

## 3. Configure the workflow entry point

The user starts **only the Chair** with a Story, Epic, design question, or
ticket candidate. If Orca offers saved workflows or reusable launch actions,
create one named **Lingtai Council** which starts the Chair with the
request and the repository context. Otherwise the supported way to start the
Chair with the prompt is the entry point; the Chair implements the workflow
in `workflow.md` by dispatching the other agents through Orca.

The existing Orca group `lingtai-council` contains all eight Council bots
and defaults to replies from the Chair. The recommended formal entry point
is a fresh **Side Chat** of `lingtai-council-chair` per new design topic;
the group is optional for shared discussion, not the workspace for
independent proposals or blind review. See [runtime-policy.md](runtime-policy.md) for the scoped
voice-outline bypass and per-dispatch model/host selection.

Do not require a full committee to start the workflow. The Chair determines
Direct, Mini, Focused or Full for every request. It records the reason,
invited roles, mandatory review, and any scope change. For Focused/Full
the Chair starts with a proportionate Grilling round, investigating facts
itself and asking only material owner decisions with recommendations.
Simple unambiguous Direct/Mini requests do not need this extra round.
An explicit Grilling request always takes precedence.

The owner does not need to restate the workflow, routing, report, or review
rubric. Example starting messages:

> I want Lingtai to support [idea / requirements].

> Let's discuss issue #938.

> Review the design in [document path].

The Chair automatically applies the standard design criteria, selects a
proportionate route, records the meeting when convened, and returns a
decision report for approval. Continue corrections, follow-ups, and
approvals in the same side chat/meeting. Do not open a new meeting merely
because the owner asks for status.

The Chair may start specialists that match the issue (e.g. UX, security or
database). Use the common prompt plus a narrowly scoped expertise instruction
and record that temporary role; do not install extra permanent bots without
a need.

## 4. Validate setup before declaring success

Perform a **dry run** with a fictional, low-risk example (do not create a
real GitHub issue). Do not spawn unnecessary experts for the test.

- Chair receives the story and reads the project instructions.
- Chair records its routing decision and opens or continues the topic's record.
- A Mini Council uses one proposer and a fresh cold reviewer; a Focused
  Council can launch two independent proposals when justified.
- Experts write separate output files. The Chair gathers them and produces
  a solution with evidence, alternatives, rationale, and remaining risks.
- Verify no agent can bypass the approval stage. A dry run must stop at
  the design approval request, without creating issues or altering code.
- Exercise resumption using the meeting path; completed evidence and
  drafts should be reused, not silently overwritten.
- Record actual Orca profile/session identifiers, launch mechanism,
  runtime/model choices, available isolation mechanisms and test results
  in `doc/council/orca-setup.md`. Do not include tokens, private
  credentials, or unsupported claims. Mark unverified capabilities unknown.

Setup is complete only when the installed Orca launch mechanism is verified
and the dry run has passed. Merely creating these Markdown files does not
register anything in Orca.

## 5. Normal operation

Start the Chair with a request. Approve the solution only when its design
and trade-offs are acceptable. After design approval, the Ticket Planner drafts
the issue plan and a fresh Ticket Auditor reviews it independently. The Chair
asks for explicit publication approval of the exact audited plan. For Direct,
one approval can cover both decisions if it explicitly covers the complete ticket. Publication is separate from executing work;
the default for Lingtai issues is held, not ready for unattended execution.

The authoritative workflow is [workflow.md](workflow.md). The established
issue-writing rules are [CLAUDE.md](../../CLAUDE.md) and
[write-ticket](../skills/write-ticket/SKILL.md).

Each topic has one record below this directory, `YYYY-MM-DD-<topic>/`, with `solution.md` and
`log.md`, however many meetings it takes, without changing the
current ADR merely because a new meeting was convened. A meeting's solution
is a proposal until approved, and an accepted Council decision does not by
itself modify an ADR or the implementation.

After verified publication or explicit closure with no remaining work,
the Chair automatically archives the full meeting-visible discussion and
design/ticket records, then removes only safe, explicitly enrolled
disposable meeting workspaces. Pending approval keeps the meeting open.
The persistent Chair chat and canonical meeting directory are retained;
read `discussion/`, `grilling.md` (when used) and `cleanup.md` for
the history and disposition. See [runtime-policy.md](runtime-policy.md)
for archive and cleanup gates. Do not sweep historical workspaces by name.
