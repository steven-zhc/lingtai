/**
 * One definition per command: the source for `lingtai --help`, for
 * `lingtai <command> --help`, and for the page `doc/cli.md` is generated from
 * (0121 §6, #617).
 *
 * No library imports, on purpose, for the reason `migrated.ts` gives: help is
 * answered by `entry.ts` before `lingtai.ts` is imported (0121 §8), so this
 * file and `help.ts` are all that run, and a unit test can load both.
 *
 * Prose is written as paragraphs and never hand-wrapped (0121 §4): one string is one
 * paragraph, and `help.ts` wraps it to the terminal. A string that starts `lingtai ` is an
 * invocation, which is painted and never wrapped; the paragraphs indented beneath it
 * describe it, and a flag row (`--flag <x>  what it does`) hangs its continuation after
 * the run of spaces. A left-edge string that is not an invocation is a note for the whole
 * command. `usage` is the invocations with their paragraphs beneath them; `examples` are
 * real invocations, except that an id is a placeholder (`<n>`, `<runId>`) — the page shares them, and a ticket
 * number belongs to nobody who reads it.
 */

export const GROUPS = ['everyday', 'waiting on you', 'daemon', 'install and upkeep'] as const
export type Group = (typeof GROUPS)[number]

export type CommandDefinition = {
  readonly name: string
  readonly group: Group
  /** One line: what it is for. At most 60 columns, so the root listing needs no wrapping. */
  readonly task: string
  /** Decides whether the command takes `--json` (0121 §5): a `changes` command takes it only when it answers with a verdict (#621), or on a subcommand that only reads (`service status`, #622). */
  readonly effect: 'reads' | 'changes'
  readonly usage: readonly string[]
  readonly examples: readonly string[]
}

/** The projections `lingtai projection` knows; `help.test.ts` holds this to `PROJECTIONS` in `projection.ts`. */
export const PROJECTION_NAMES = ['task_view', 'finding_backlog', 'spend', 'ticket_report'] as const

/** The accounts `lingtai account` knows; `account-lift.test.ts` holds this to `Account`. */
export const ACCOUNT_NAMES = ['claude-code', 'codex', 'copilot', 'antigravity', 'github'] as const

const define = <const N extends string>(
  definition: CommandDefinition & { readonly name: N },
): CommandDefinition & { readonly name: N } => definition

export const COMMANDS = [
  define({
    name: 'add',
    group: 'everyday',
    task: 'onboard a repository, on GitHub or on this machine',
    effect: 'changes',
    usage: [
      'lingtai add [<owner>/<repo>] [flags]',
      '  A GitHub repository the App is installed on, or — with no argument, or --local <dir> — a git checkout on this machine.',
      '  --github <owner>/<repo>   same as the positional',
      '  --local <dir>             a directory on this machine instead',
      '  --project <github|local>  answers the question above, when neither a slug nor --local is given',
      '  --github-app <create|skip>',
      '      create or skip the App, asked only when none is configured',
      '  --github-auth <gh|app>',
      '      how this machine reaches GitHub, asked when nothing is set or none: the signed-in gh login, or the App. gh is checked, not trusted',
      '  --main <branch>',
      "      the branch the recipe governs and merges into (branch.main). A recipe's own branch.main contradicting it is refused. default: the repository's own default branch (--base is the old name for this flag, and is refused)",
      '  --mode <team|solo>',
      '      does anyone else work on this repository? team is the default: Lingtai works on a personal branch and you send main a PR',
      '  --login <login>',
      '      team mode on a machine that does not know your GitHub login: the issues assigned to it are the ones taken',
      '  --personal <branch>',
      '      team mode: the branch Lingtai works on, yours alone. default: <login>/<machine>, or lingtai-base for a local project',
      '  --tickets <github|db>',
      '      where tickets come from, instead of being asked. local takes db only (#396)',
      '  --kinds <a,b,c>',
      '      which labels are work, first taken first. default: bug, feature, tech-debt, documentation',
      '  --agent <claude-code|codex>  which implement agent writes the change',
      "  --model <name>, or --model ''",
      "      the implement agent's model; '' for the runtime's own default",
      '  --reviewer <agent|none>      which review agent reads it cold, or none',
      "  --reviewer-model <name>, or --reviewer-model ''",
      "      the review agent's model; '' for the runtime's own default",
      '  --install <cmd>              what prepares a worktree, e.g. npm ci',
      '  --build <cmd|none>           a check that must pass before review; repeat it for more than one',
      '  --check-build yes|no         try install and build once first; --defaults skips it unless yes',
      '  --land <branch|hold>',
      '      where an attempt lands, or hold every one for a person at proposed',
      '  --refusal-fixes <n>          fixes after a refusal an attempt may buy',
      '  --conflict-resolutions <n>   merge conflict resolutions an attempt may buy',
      '  --wall <duration>            wall time per agent run, e.g. 1h',
      '  --budget <usd>               a dollar ceiling per agent run',
      '  --defaults, --yes',
      '      use the default of every question whose answer was detected or is easy to change later. With no terminal, this or an answer to every question is required. Before anything is registered the checks and the landing are printed, and a run that took the defaults for an empty build or an unattended landing stops there unless --defaults named it',
    ],
    examples: ['lingtai add steven-zhc/lingtai', 'lingtai add --local ~/code/app --tickets db --defaults'],
  }),
  define({
    name: 'run',
    group: 'everyday',
    task: 'take the queue, in the recipe’s priority order',
    effect: 'changes',
    usage: [
      'lingtai run <project> [flags]',
      '  --issue <n>   one nominated issue instead of the queue',
      '  --max <n>     stop after n items; continues what you approved first, then takes the queue',
      '  --once        the same as --max 1',
      '  --no-merge    stop after the steps and ask before merging',
    ],
    examples: ['lingtai run lingtai --once', 'lingtai run lingtai --issue <n> --no-merge'],
  }),
  define({
    name: 'status',
    group: 'everyday',
    task: 'what is runnable, and what is holding the rest',
    effect: 'reads',
    usage: [
      'lingtai status [<project>] [--all] [--json] [--no-color]',
      '  Takes nothing and claims nothing.',
      '  --all   include items that have left the queue, and why',
      '  --json  one document instead of the sections',
    ],
    examples: ['lingtai status', 'lingtai status lingtai --all'],
  }),
  define({
    name: 'now',
    group: 'everyday',
    task: 'ask for one ticket ahead of the queue',
    effect: 'changes',
    usage: [
      'lingtai now [<project>] --issue <n> [--json] [--no-color]',
      'lingtai now <project> <n> [--json] [--no-color]',
      '  <project> defaults to the only one registered.',
    ],
    examples: ['lingtai now lingtai --issue <n>', 'lingtai now --issue <n>'],
  }),
  define({
    name: 'pr',
    group: 'everyday',
    task: 'what a team project’s draft holds, and where its open PR is',
    effect: 'changes',
    usage: [
      'lingtai pr [<project>] [--json] [--no-color]',
      '  The draft, which is the next PR, not yet submitted: the tickets landed since the last PR was frozen. And the open PR: its number on GitHub, its state and the steps it has been through. Under an open PR, one fixing: line per pr-fix ticket fixing it, as the board words it (a ticket nobody has claimed yet is not named: only the board asks the ticket source). A solo project has no PR page: it lands on branch.main itself.',
      '  --json: key a PR on host.number; n is Lingtai’s internal number.',
      'lingtai pr submit [<project>] [--json] [--no-color]',
      '  Freezes branch.personal at one commit and starts the PR. Refused while another PR is open, saying which, and in a solo project. Refused with nothing landed, and records nothing. Tickets the frozen commit does not hold stay in the draft for the next PR. A submit Lingtai cannot carry out returns its tickets to Next PR, and says why. It is served by a running conductor: lingtai start, or lingtai run.',
      'lingtai pr retry [<project>] [--pr <number>] [--json] [--no-color]',
      '  Check a waiting PR again: after resolving a conflict by hand on the PR branch, or after re-running a workflow on GitHub. The conductor takes the branch as you pushed it if it still holds the frozen commit.',
      'lingtai pr rounds [<project>] [--pr <number>] [--json] [--no-color]',
      '  Give the conflict agent 3 more rounds for the main commit the PR waits on. Refused for any wait that is not a conflict.',
      '  --pr <number>   the PR’s number as lingtai pr shows it (#5 → 5)',
      'lingtai pr back [<project>] [--json] [--no-color]',
      '  Take the PR back to Draft: closes the draft pull request on GitHub. Its tickets join the draft. Refused while a step runs.',
      'lingtai pr summary [<project>] [--file <path>] [--json] [--no-color]',
      '  Prints the open PR’s summary. --file replaces it with the file’s text and waits for the description to be pushed to GitHub. Only the summary is yours: the ticket lines and Closes lines are regenerated. Refused for a PR that is merged or closed.',
    ],
    examples: ['lingtai pr', 'lingtai pr submit lingtai', 'lingtai pr retry lingtai'],
  }),
  define({
    name: 'attach',
    group: 'everyday',
    task: 'follow a run’s log, from the beginning',
    effect: 'reads',
    usage: [
      'lingtai attach <runId>',
      '  What a run is doing, as it does it, however late you attach. Reads a file and asks nothing of the daemon or the database, so it answers on a stopped system. A landed run has no log: 0034 keeps exactly the ones still owed an explanation.',
    ],
    examples: ['lingtai attach <runId>'],
  }),
  define({
    name: 'backlog',
    group: 'everyday',
    task: 'the minor findings passing steps raised',
    effect: 'changes',
    usage: [
      'lingtai backlog [<project>] [--all] [--json] [--no-color]',
      '  The open ones. --all adds the decided ones, and what was decided.',
      'lingtai backlog accept <project> <key> --kind <kind> [--unheld]',
      '  Open one as an issue through the ticket store. One key: there is no accept-all. Without --kind, opens the issue of an entry already accepted — safe to repeat, never a second.',
      '  --unheld   without lingtai:hold, so the next turn may take it',
      'lingtai backlog decline <project> <key> --reason <why>',
      '  Recorded, so the next attempt does not ask again.',
    ],
    examples: ['lingtai backlog lingtai', 'lingtai backlog accept lingtai <findingId> --kind tech-debt'],
  }),
  define({
    name: 'report',
    group: 'everyday',
    task: 'what the pipeline did over a window of days',
    effect: 'reads',
    usage: [
      'lingtai report [--window today|7d] [--kind <k>] [--project <p>] [--json] [--no-color]',
      'lingtai report --from <date> --to <date> [--kind <k>] [--project <p>]',
      '  Tickets landed, closed and open, the refusal fixes and cost of the landed ones, spend by kind, and the tickets that went round most.',
      '  --window <w>    today, or 7d: the last seven days (the default)',
      '  --from <date>   first day of a range, as YYYY-MM-DD, local time',
      '  --to <date>     last day of it, included; with --from, never with --window',
      '  --kind <k>      one kind; unclassified tickets are left out',
      '  --project <p>   one project; every project by default',
      '  --json          one document instead of the sections',
      '  Only reads: it changes nothing, and a projection that is behind is said on stderr while the figures are still printed.',
    ],
    examples: ['lingtai report', 'lingtai report --window today --project lingtai --json'],
  }),
  define({
    name: 'ticket',
    group: 'everyday',
    task: 'a project’s own tickets, where the recipe keeps them',
    effect: 'changes',
    usage: [
      'lingtai ticket list [--all] [--project <p>] [--json] [--no-color]',
      "  Only for a project whose recipe keeps tickets in Lingtai's database (source.tickets: db); GitHub-backed ones are read with gh issue list. Open ones by default; --all adds closed ones.",
      'lingtai ticket close <n> [--project <p>]',
      '  Closes that row — not lingtai close, which ends a work item on the log. The daemon drops it on its next sweep, not at once.',
      'lingtai ticket new [--project <p>]',
      '  Opens $VISUAL or $EDITOR on a form: a title, a labels: line, a blocked by: line (ticket numbers, e.g. 3, 5), then the body. Quitting with the form unchanged does nothing. No kind label and the ticket is created with a warning the queue will not take it.',
      'lingtai ticket new --title <t> [--label <a,b>] [--blocked-by <n,n>] [--body <t> | -]',
      '  No editor: creates the ticket from the flags. --body - reads the body from stdin. --label, --blocked-by and --body need --title.',
      '  --blocked-by names tickets this one waits for; each must exist.',
      'lingtai ticket edit <n> [--project <p>]',
      '  The same form, started from the ticket; writes what changed, including its blocked by: line.',
      'lingtai ticket edit <n> [--project <p>] [--title <t>] [--append <text> | --body-file <path|->]',
      '  No editor: changes the title and/or body from the flags. --append adds one paragraph at the end of the body; --body-file replaces it (- reads stdin); not both. An attempt already running keeps the body it was claimed with (#1291, #1292) — the edit reaches the next one.',
      '--project <p> is required with more than one project registered.',
    ],
    examples: [
      'lingtai ticket list --project lingtai',
      'lingtai ticket new --project lingtai',
      'lingtai ticket new --title "Fix the footer link" --label bug',
    ],
  }),
  define({
    name: 'board',
    group: 'everyday',
    task: 'serve, stop or inspect the board',
    effect: 'changes',
    usage: [
      'lingtai board start [--port <n>] [--dir <path>] [--no-open]',
      '  Serve the board pnpm build wrote beside this CLI, in this process: the URL is printed, a browser opened, ctrl-c stops it. From the source there is no built board:',
      '  pnpm --filter @lingtai/board dev',
      '  --port <n>    default 17820, or board.port in ~/.lingtai/config.yml',
      '  --dir <path>  a built board somewhere else',
      '  --no-open     no browser — what the service’s job passes',
      'lingtai board stop',
      '  Stop the board this machine is running. Not shutdown, which waits for an attempt. Where a supervisor keeps the board, this is its stop, and it stays stopped until lingtai service start.',
      'lingtai board restart',
      '  Stop, then start. Refuses nothing first: a UI at the wrong commit costs a reload.',
      'lingtai board status [--port <n>] [--json] [--no-color]',
      '  Who serves it, whether a board answers, whether a supervisor keeps one — three facts, none concluded from another.',
    ],
    examples: ['lingtai board start', 'lingtai board status'],
  }),
  define({
    name: 'env',
    group: 'everyday',
    task: 'the values a project’s agents are given',
    effect: 'changes',
    usage: [
      'lingtai env set <project> KEY=VALUE',
      '  Write one value into ~/.lingtai/env/<project>.env.',
      'lingtai env set <project> KEY',
      '  Read the value from stdin, unechoed.',
      'lingtai env list <project> [--json] [--no-color]',
      '  Names and which layer answered — never values.',
      'lingtai env unset <project> KEY',
      '  Remove one.',
    ],
    examples: ['lingtai env set lingtai API_TOKEN', 'lingtai env list lingtai'],
  }),
  define({
    name: 'end',
    group: 'everyday',
    task: 'replay the end step for items that landed',
    effect: 'changes',
    usage: [
      'lingtai end replay [<project>] [--issue <n>]',
      '  Resolve the end step for items that landed, and deliver what it resolves to. --issue limits it to one.',
    ],
    examples: ['lingtai end replay lingtai --issue <n>'],
  }),
  define({
    name: 'approve',
    group: 'waiting on you',
    task: 'merge what a held run produced',
    effect: 'changes',
    usage: [
      'lingtai approve <project> --issue <n> [--note <text>] [--json]',
      '  Merge what a held run produced, if its head has not moved since the approval was asked for.',
      '  --note <text>   recorded with the approval, and required when a step still refuses the head: approving then waives each refusing step, with this as why',
    ],
    examples: ['lingtai approve lingtai --issue <n>'],
  }),
  define({
    name: 'answer',
    group: 'waiting on you',
    task: 'answer a question a ticket was held on',
    effect: 'changes',
    usage: [
      'lingtai answer <project> --issue <n> "<choice>" [--json]',
      '  Answer it on the record: back in the queue, and every attempt at the ticket is told the answer — no editing the issue body.',
      'lingtai answer <project> --issue <n> [--pick <q>=<a> ...] [--json]',
      '  Answer what a step or triage asked: the answers are written into the ticket body, then the step that asked continues on its saved work. A question with no --pick takes its recommended answer.',
    ],
    examples: [
      'lingtai answer lingtai --issue <n> "use the second option"',
      'lingtai answer lingtai --issue <n> --pick 1=b',
    ],
  }),
  define({
    name: 'ask',
    group: 'waiting on you',
    task: 'hold a ticket on a decision before any run',
    effect: 'changes',
    usage: [
      'lingtai ask <project> --issue <n> "<question>" [--json]',
      '  Nothing is spent, the queue passes over the ticket, and lingtai status prints the question.',
    ],
    examples: ['lingtai ask lingtai --issue <n> "which groups?"'],
  }),
  define({
    name: 'fix-refusal',
    group: 'waiting on you',
    task: 'one more implementation round on saved work',
    effect: 'changes',
    usage: [
      'lingtai fix-refusal <project> --issue <n> [--if-head <sha>] [--json]',
      '  Run one more implementation round on saved work, then repeat the checks without waiving a refusal.',
    ],
    examples: ['lingtai fix-refusal lingtai --issue <n> --if-head <sha>'],
  }),
  define({
    name: 'redo-step',
    group: 'waiting on you',
    task: 'run the step that stopped again, on the saved work',
    effect: 'changes',
    usage: [
      'lingtai redo-step <project> --issue <n> [--if-head <sha>] [--json]',
      '  The same attempt runs the step a crash or a red stopped again, on its saved head: no fixer, nothing cut from base, and no round or restart spent. --if-head refuses if the saved head is a different commit.',
    ],
    examples: ['lingtai redo-step lingtai --issue <n> --if-head <sha>'],
  }),
  define({
    name: 'start-new-attempt',
    group: 'waiting on you',
    task: 'end a wait with a new run',
    effect: 'changes',
    usage: [
      'lingtai start-new-attempt <project> --issue <n> [--note <why>] [--into-body <text>] [--json]',
      '  Queues a new attempt for a blocked item — held for approval or not — and that attempt cuts a fresh branch from a base that has since moved. The actor is still recorded in by.',
    ],
    examples: ['lingtai start-new-attempt lingtai --issue <n> --note "base moved"'],
  }),
  define({
    name: 'close',
    group: 'waiting on you',
    task: 'end a ticket nobody is going to do',
    effect: 'changes',
    usage: [
      'lingtai close <project> --issue <n> "<reason>" [--json]',
      '  The queue stops offering it because the log says it is over. Nothing lifts a close: if the work is wanted again, open a new ticket.',
    ],
    examples: ['lingtai close lingtai --issue <n> "superseded"'],
  }),
  define({
    name: 'start',
    group: 'daemon',
    task: 'hold the projections current and take work',
    effect: 'changes',
    usage: [
      'lingtai start [--no-conduct] [--no-merge] [--verbose] [--no-color]',
      '  Reads no standing signal: a pause or a shutdown aimed at an earlier daemon was not aimed at this one. If another daemon holds the lock this starts nothing and says so. Unchecked — lingtai restart is the checked start.',
      '  --no-conduct   projections only, take nothing',
      '  --no-merge     as for lingtai run',
      '  --verbose      every line the conductor writes, as well',
    ],
    examples: ['lingtai start', 'lingtai start --no-conduct'],
  }),
  define({
    name: 'daemon',
    group: 'daemon',
    task: 'the old name of start, still answered',
    effect: 'changes',
    usage: [
      'lingtai daemon [--no-conduct] [--no-merge] [--no-color]',
      '  Still answers: an installed LaunchAgent or systemd unit has this name written into it (#159). It is lingtai start.',
    ],
    examples: ['lingtai daemon --no-conduct'],
  }),
  define({
    name: 'service',
    group: 'daemon',
    task: 'keep the daemon and the board running',
    effect: 'changes',
    usage: [
      'lingtai service install|start|shutdown [why]|restart [why]|uninstall',
      'lingtai service status [--json]',
      '  Two jobs, the daemon and the board: a LaunchAgent each on macOS, a systemd user unit each on Linux. No service manager? run lingtai daemon and lingtai board start in the foreground. shutdown drains the conductor through the log, waits for the attempt, unloads it, then stops the board. restart is that and start, unchecked — lingtai restart is the checked one. status reports each job on its own: one word for both would hide a board that is up beside a conductor launchd keeps respawning.',
    ],
    examples: ['lingtai service install', 'lingtai service status'],
  }),
  define({
    name: 'restart',
    group: 'daemon',
    task: 'drain, wait for the attempt, and start one daemon',
    effect: 'changes',
    usage: [
      'lingtai restart [why] [flags] [--no-color]',
      '  Here, or through lingtai service when a supervisor keeps it. Refuses a commit the tracking remote does not have, a dirty worktree, and what lingtai doctor failed on. Ctrl+C during the wait leaves the drain standing; the next restart picks it up.',
      '  --dirty            start from a dirty worktree, having read why not',
      '  --despite-doctor   start in spite of failed doctor checks',
      '  --force, --timeout as for lingtai shutdown',
      '  --no-conduct, --no-merge',
      '      as for lingtai start; refused under a supervisor',
    ],
    examples: ['lingtai restart "picking up #88"'],
  }),
  define({
    name: 'shutdown',
    group: 'daemon',
    task: 'stop the daemon after the ticket in flight',
    effect: 'changes',
    usage: [
      'lingtai shutdown [why] [--force] [--timeout <duration>] [--no-color]',
      '  The attempt finishes first, so the steps and the merge lane run too. It does not outlive the daemon it was sent to.',
      '  --force                do not wait. The agent is left running and the next conductor kills it',
      '  --timeout <duration>   give up waiting after this and exit anyway. Not with --force',
    ],
    examples: ['lingtai shutdown "deploying"', 'lingtai shutdown --timeout 10m'],
  }),
  define({
    name: 'pause',
    group: 'daemon',
    task: 'stop one project, or every project, taking new tickets',
    effect: 'changes',
    usage: [
      'lingtai pause [project] [--no-color]',
      "  Locks the project, or every registered project when none is named. A person's pause carries no reason and holds until lingtai resume. An attempt already in flight finishes; nothing new starts. The pause is in the log and outlasts a daemon restart: it stands until lingtai resume lifts it. Not so for lingtai run, which takes no ticket while a pause stands, daemon or none: one already working finishes the ticket in hand and takes no other.",
    ],
    examples: ['lingtai pause lingtai', 'lingtai pause'],
  }),
  define({
    name: 'resume',
    group: 'daemon',
    task: 'take tickets again, for one project or every project',
    effect: 'changes',
    usage: [
      'lingtai resume [project] [--no-color]',
      '  Unlocks the project. With none named it unlocks every paused registered project and also lifts a conductor-wide pause or a shutdown request that stands.',
    ],
    examples: ['lingtai resume lingtai', 'lingtai resume'],
  }),
  define({
    name: 'ceiling',
    group: 'daemon',
    task: "raise today's spending ceiling",
    effect: 'changes',
    usage: [
      'lingtai ceiling raise <usd>',
      "  Raises today's ceiling to <usd> dollars, a figure above both what has been spent and today's ceiling, at any time of the day. Lasts until midnight; the configuration (limits.day_usd) is not changed. Refused while no ceiling is configured, or while today's spend cannot be read.",
    ],
    examples: ['lingtai ceiling raise 40'],
  }),
  define({
    name: 'init',
    group: 'install and upkeep',
    task: 'a bare machine to the board, on the wizard',
    effect: 'changes',
    usage: [
      'lingtai init [flags]',
      '  Git and the agents looked at, a store connected to and its tables made, ~/.lingtai/config.yml written. Run it again to continue, or to see what is set.',
      '  --store <sqlite|postgres>',
      '      the store, instead of being asked. postgres takes --database-url with it',
      '  --database-url <url>   instead of being asked',
      "  --port <n>             the board's port, for this run. default: 17820, or board.port",
      '  --project <github|local>  the first project, instead of being asked',
      '  --local <dir>             a directory on this machine, as the project',
      '  --github-app <create|skip>',
      '      create or skip the App, asked only when none is configured',
      '  --github-auth <gh|app|none>',
      '      how this machine reaches GitHub, asked on every run: the signed-in gh login, the App, or none. gh is checked, not trusted',
      '  --day-usd <dollars|none>',
      '      the most one day may spend, default 100; none removes it',
      '  --main <branch>           the branch a local project governs',
      '  --mode <team|solo>        does anyone else work here? team is the default',
      '  --personal <branch>       team mode: the branch Lingtai works on',
      '  --tickets <github|db>     where tickets come from',
      '  --kinds <a,b,c>          which labels are work, first taken first',
      '  --agent <claude-code|codex>  which implement agent writes the change',
      "  --model <name>, or --model ''",
      "      the implement agent's model; '' for the runtime's own default",
      '  --reviewer <agent|none>      which review agent reads it cold, or none',
      "  --reviewer-model <name>, or --reviewer-model ''",
      "      the review agent's model; '' for the runtime's own default",
      '  --install <cmd>              what prepares a worktree, e.g. npm ci',
      '  --build <cmd|none>           a check that must pass before review; repeat it for more than one',
      '  --check-build yes|no         try install and build once first; --defaults skips it unless yes',
      '  --land <branch|hold>',
      '      where an attempt lands, or hold every one for a person at proposed',
      '  --refusal-fixes <n>          fixes after a refusal an attempt may buy',
      '  --conflict-resolutions <n>   merge conflict resolutions an attempt may buy',
      '  --wall <duration>            wall time per agent run, e.g. 1h',
      '  --budget <usd>               a dollar ceiling per agent run',
      '  --defaults, --yes',
      '      use the default of every question whose answer was detected or is easy to change later. With no terminal, this or an answer to every question is required. The checks and the landing are printed before a project is registered, and a run that took the defaults for an empty build or an unattended landing stops there unless --defaults named it',
    ],
    examples: ['lingtai init', 'lingtai init --store sqlite --defaults'],
  }),
  define({
    name: 'version',
    group: 'install and upkeep',
    task: 'the version, and which artifact is running',
    effect: 'reads',
    usage: ['lingtai version [--json] [--no-color]', '  Platform, binary or script, and the Node running it.'],
    examples: ['lingtai version', 'lingtai version --json'],
  }),
  define({
    name: 'upgrade',
    group: 'install and upkeep',
    task: 'fetch and switch to the newest release',
    effect: 'changes',
    usage: [
      'lingtai upgrade [--despite-doctor]',
      '  Fetch the newest release from GitHub Releases, check its checksums, unpack it beside this one in ~/.lingtai/versions, drain what conducts, then move ~/.local/bin/lingtai. Starts nothing. With lingtai doctor, the one request to the network this tool makes on its own account.',
      '  --despite-doctor   upgrade in spite of failed doctor checks',
    ],
    examples: ['lingtai upgrade'],
  }),
  define({
    name: 'rollback',
    group: 'install and upkeep',
    task: 'go back to an older installed version',
    effect: 'changes',
    usage: [
      'lingtai rollback [<version>]',
      '  Run ~/.local/bin/lingtai from an older version still in ~/.lingtai/versions — the newest one below the current, unless named.',
    ],
    examples: ['lingtai rollback', 'lingtai rollback 0.9.0'],
  }),
  define({
    name: 'uninstall',
    group: 'install and upkeep',
    task: 'remove everything under ~/.lingtai and the shim',
    effect: 'changes',
    usage: [
      'lingtai uninstall [--yes] [--nothing-conducts]',
      '  Ask once, remove everything under ~/.lingtai and the shim, then name what it could not: the GitHub App, and the log where the log is a server.',
      '  --yes               do not ask',
      "  --nothing-conducts  remove a conductor's state though the lock under ~/.lingtai/locks could not be read",
    ],
    examples: ['lingtai uninstall'],
  }),
  define({
    name: 'doctor',
    group: 'install and upkeep',
    task: 'check everything that can be checked',
    effect: 'reads',
    usage: [
      'lingtai doctor [--verbose] [--json] [--no-color] [--fix]',
      '  Lists only what needs attention; --verbose lists every check, explained.',
      '  --fix is the one way doctor writes: it rewrites a recipe refused for an old spelling (repo.base, worktree.base, take: both) as a new recipe change, and nothing else. It cannot be combined with --json. Exits non-zero on any failure. Under --json a failing report is still the report document, on exit 1: test .error first (the report could not be produced), then .failed.',
    ],
    examples: ['lingtai doctor', 'lingtai doctor --verbose', 'lingtai doctor --json'],
  }),
  define({
    name: 'clean',
    group: 'install and upkeep',
    task: 'remove orphan worktrees and run logs no longer owed',
    effect: 'changes',
    usage: [
      'lingtai clean [<project>] [--yes] [--no-color]',
      '  Lists each worktree under ~/.lingtai/worktrees that no running attempt uses, untouched for an hour and with no uncommitted changes, and each run log whose ticket landed, closed or was satisfied, with its size and the reason. Takes no lock and appends nothing. Whatever cannot be read is listed as could not be checked and kept, and the exit is 1.',
      '  --yes               remove what is listed',
    ],
    examples: ['lingtai clean', 'lingtai clean lingtai --yes'],
  }),
  define({
    name: 'remove',
    group: 'install and upkeep',
    task: 'remove a project: archive its files under removed/<name>',
    effect: 'changes',
    usage: [
      'lingtai remove <name> [--yes] [--no-color]',
      "  Refuses unless the project is paused, no ticket of it is claimed, no PR agent of it is in flight and no lock of it is held, and while removed/<name> exists before the removal; each refusal names what holds it. Then appends ProjectRemoved, moves the project's files (recipe folder, env file, mirror, worktrees, run logs, cache) into ~/.lingtai/removed/<name> at their home-relative paths, sets the env file to mode 600 without printing it (a symlink is moved as a link; a target inside the archive gets the mode, one outside is never touched and the output says no mode was applied), and leaves the project's lock files in place, naming them (a lock file is never unlinked). The name is never used again. Run again after an interruption, it finishes the move and appends nothing. The repository, its branches, issues and labels are never touched.",
      '  --yes               do not ask',
    ],
    examples: ['lingtai remove lingtai', 'lingtai remove lingtai --yes'],
  }),
  define({
    name: 'account',
    group: 'daemon',
    task: "lift an account's limit",
    effect: 'changes',
    usage: [
      'lingtai account lift <account> [--no-color]',
      `  Says an account — a runtime, or github — is no longer at its limit. Projects that use it take work again at the next look. Appends nothing when no limit stands. Accounts: ${ACCOUNT_NAMES.join(', ')}`,
    ],
    examples: ['lingtai account lift claude-code', 'lingtai account lift github'],
  }),
  define({
    name: 'projection',
    group: 'install and upkeep',
    task: 'how far projections lag, and rebuild one',
    effect: 'changes',
    usage: [
      'lingtai projection lag [--json] [--no-color]',
      '  How far each projection is behind the log.',
      'lingtai projection rebuild <name>',
      '  Drop the table, reset the checkpoint, replay.',
      `Projections: ${PROJECTION_NAMES.join(', ')}`,
    ],
    examples: ['lingtai projection lag', 'lingtai projection rebuild spend'],
  }),
  define({
    name: 'events',
    group: 'install and upkeep',
    task: 'the events this version writes, by step',
    effect: 'reads',
    usage: [
      'lingtai events [<name>] [--json] [--no-color]',
      '  Reads the list bundled with this version; needs no project and no network.',
      '  --json  the manifest instead of the sections',
    ],
    examples: ['lingtai events', 'lingtai events TicketReleased --json'],
  }),
  define({
    name: 'token',
    group: 'install and upkeep',
    task: 'set the Claude, Copilot or Codex credential a sandboxed run holds',
    effect: 'changes',
    usage: [
      'lingtai token claude',
      '  Prints how to get the token first, then runs `claude setup-token` for you and writes what it prints to claude.oauth_token in ~/.lingtai/config.yml (0600), keeping every other key. If that cannot be read from its output, asks you to paste the token at a hidden prompt. A token already set is asked about: replace or keep. LINGTAI_CLAUDE_OAUTH_TOKEN, when exported, wins over the file. Needs a terminal. The token is never printed, logged or put on a command line. The run gets it as CLAUDE_CODE_OAUTH_TOKEN and a configuration directory of its own: the hook settings and copies of your user-level CLAUDE.md, skills/ and agents/, but no MCP servers, plugins, settings.json or login.',
      'lingtai token copilot',
      '  Prints how to get the token first and offers to open the GitHub new-token page in your browser. Asks, at a hidden prompt, for a fine-grained personal access token (github_pat_…) with the Copilot Requests permission and writes it to copilot.github_token in ~/.lingtai/config.yml (0600), keeping every other key. A classic ghp_ token, which Copilot ignores, is refused by name. LINGTAI_COPILOT_GITHUB_TOKEN, when exported, wins over the file. Needs a terminal. The token is never printed, logged or put on a command line.',
      'lingtai token codex',
      '  Prints how Codex signs in, runs `codex login` with your terminal, then reads `codex login status` and says whether you are signed in. Codex keeps the login; Lingtai stores nothing. Asks first when already signed in. Needs a terminal.',
    ],
    examples: ['lingtai token claude', 'lingtai token copilot', 'lingtai token codex'],
  }),
  define({
    name: 'verify',
    group: 'everyday',
    task: 'run acceptance cases in Chromium and write Allure results',
    effect: 'changes',
    usage: [
      'lingtai verify install',
      "  Downloads Chromium into <LINGTAI_HOME>/browsers (about 150 MB) with Playwright's own installer, unless it is already there, and prints where it is and its revision. verify run, seed run and the daemon download it themselves the first time they need it; this does it ahead of time. A PLAYWRIGHT_BROWSERS_PATH you exported is used instead, and said so. Exits 0 when installed, 2 when the download fails.",
      'lingtai verify init [--name <env>] [--project <p>]',
      '  Works in a worktree of its own cut from the base branch of the project as pushed, never your checkout. Has an agent that can read that worktree and nothing else draft verify.environments.<env> (default web), starts the draft until every ready answers (a failure goes back for a revised draft, three tries at most), proves one example seed on it (0132 §12; the first wrong step goes back for a revised seed, three tries at most, and a seed never proven is not written), and shows the draft, the tries and the ports. Only your yes writes: a backup recipe.yml.<time>.bak; then the example seed, the write-seed skill and the cases example, never over an existing file, in one commit pushed to the base branch (nothing in your checkout changes; the branch must not be the one checked out there); and only then the recipe. A landing that is refused leaves the recipe as it was. A recipe that changed since the draft was shown is refused. It asks, so it needs a terminal.',
      'lingtai verify run <cases> --base <url> [--out <dir>]',
      'lingtai verify run <cases> --env <name> [--project <p>] [--keep] [--here] [--out <d>]',
      '  Runs each use case of a cases file (ADR 0132) in Chromium: `do:` and text `check:` steps, one model call each to pick an element or read a value; code checks the value came from that element and does every comparison. Writes <dir>/allure-results/ — one result per use case, a step per line, a screenshot per step, a trace.zip per use case — and prints the path and `npx allure serve <path>`. Prints the model calls and their spend; appends no event. `look:` and `check: style` steps are skipped for now.',
      '  --base <url>      an application you started; `do: open /path` joins it. A `given:` line is broken here, because a seed runs inside an environment Lingtai started: use --env, or `lingtai seed run` for one seed',
      "  --env <name>      a recipe environment (verify.environments): sets up {run:dir} and its {port:<name>}s, runs setup and start, waits for ready, runs the cases, and stops the process group on every exit: red, a crash and Ctrl+C. Runs in a worktree of its own, cut from the base branch of the project as pushed (a checkout whose board is already running is no clash), made ready with steps.prepared of the recipe run actions, and removed at the end; the cases file is read from there, so it must be on the base, and cases.steps.json is written back to this checkout. A SIGKILL of this command cannot be covered, and leaves a worktree that the next seed write, seed run, verify init or verify run removes. One of --base and --env. A `given:` line runs its seed in the environment this started, on a port made again after each restart; the seed model's calls are in the spend line, and seeds.log is written beside environment.log",
      '  --project <p>     which project --env reads the recipe of (default: the only one registered)',
      "  --keep            keep the environment's {run:dir} and the worktree, and print where they are",
      '  --here            run --env in the current checkout instead of a worktree of its own, for cases not yet pushed or a checkout already made ready',
      '  --out <dir>       where allure-results/ goes (default: a new directory under the system temp); refused if allure-results/ exists',
      '  Exits 0 when every use case passed, 1 when one failed or was broken, 2 when the run could not start (a cases file that does not parse, Chromium could not be installed, the base not reachable, an environment that failed: its step and output tail are printed, the whole log is <dir>/environment.log) and 130 when interrupted. Chromium is downloaded on first use into ~/.lingtai/browsers; `lingtai verify install` does it now',
    ],
    examples: [
      'lingtai verify init',
      'lingtai verify run tickets/1547/cases.md --base http://localhost:3000',
      'lingtai verify run tickets/1547/cases.md --env web',
    ],
  }),
  define({
    name: 'seed',
    group: 'everyday',
    task: 'run, write, merge, drop, list and show seeds',
    effect: 'changes',
    usage: [
      'lingtai seed run "<sentence>" [--name <seed>] [--env <name>] [--keep] [--here]',
      '  Starts a fresh recipe environment, runs the seed the sentence asks for, checks it took, and leaves the application running at that state until Ctrl+C. The seed is chosen by one small model call over every SEED.md, which says why, or is the one --name names (no model call); none fitting starts nothing and exits 2. Prints each command with the tail of its output and its exit code (the whole output is in seeds.log), whether the seed took, the address, and, when the seed left cookies, how to open a browser carrying them. Not taken: the application stays up so you can look, and the exit is 1 after the stop. Ctrl+C stops the environment, runs its `clean` and removes {run:dir} (not with --keep). It takes no project lock and appends no event, so it may run beside a daemon; its model calls and their spend are printed at the end. --env is required when the recipe has more than one environment; --project and --keep are as for `verify run --env`. Any sentence will do, `list` and `write` included. Runs in a worktree of its own, cut from the base branch of the project as pushed (so the seeds are read from there, not from this checkout, and a checkout whose board is already running is no clash), made ready with steps.prepared of the recipe run actions, and removed at the end; --keep leaves it with the environment and prints its path. --here runs in the current checkout instead, for a person already in a worktree of their own or trying a seed not yet pushed. `seed list` and `seed show` read the base branch as pushed in the same way, and take --here for the current checkout.',
      'lingtai seed write "<sentence>" [--env <name>] [--project <p>]',
      "  Has an agent write a seed with the write-seed skill, on a branch seed/<name> in a worktree of Lingtai's own cut from the personal branch (main in a solo project); the name is the seed directory the agent makes. After each of the agent's turns Lingtai proves the seed (0132 §12, five answers in one environment) and briefs the next turn with the first wrong answer, until it is proven or runtime.limits.run is spent. The branch is pushed, the diff and proven / not proven are printed (1 for not proven), and the agent's cost and the seed model's calls are totalled. An existing branch of that name is refused. Opens no PR; touches no checkout.",
      'lingtai seed merge <name> [--project <p>]',
      '  Merges seed/<name> into the personal branch with a merge commit, pushes, and removes the branch and the worktree. A conflict is given to an agent; unresolved, the worktree is left with the commands to finish by hand.',
      'lingtai seed drop <name> [--project <p>]',
      '  Removes the worktree and the branch seed/<name> of a seed not wanted.',
      'lingtai seed list [--project <p>] [--here] [--json] [--no-color]',
      "  Prints the seeds the base branch has as pushed, read as `seed run` reads them (the recipe's verify.seeds in a worktree cut from it and removed at the end; --here reads the top level of the current directory's checkout instead): the seeds directory as the heading, then each seed as its name in colour, its description under it and a block of facts — its needs, then one line per param — with a blank line between seeds; a directory that was refused follows as a thing of its own, marked ✗, with the reason as its fact. With --json, one `seed list` document: `seeds` (name, description, dir, needs, params, run, takenIf, takenWhen) and `refused` (dir, reason); the recipe or the seeds unreadable is an `error` document and exit 2. Starts no environment, calls no model, takes no lock and appends no event. Exits 0 when the seeds were read (none prints `no seeds`), 2 when the recipe or the seeds could not be read.",
      'lingtai seed show <name> [--project <p>] [--here] [--json] [--no-color]',
      '  Prints one seed, read as `seed list` reads it: its name as the heading, its description under it, then as facts its dir (relative to the checkout), needs (`none` when it has none), each param under its own name (`params none` when it has none) and the commands Lingtai calls (`run`, `taken-if`, and `taken-when` when it has one), then the body of its SEED.md as written under a `SEED.md` heading. An unknown name, or one whose directory was refused, is answered as `seed run --name` answers it, with the list after it, and exits 2. With --json, one `seed show` document with the seed and its `body`; an unknown or refused name, or an unreadable recipe or seeds, is an `error` document (codes `unknown-seed`, `refused-seed`, `recipe`, `seeds-unreadable`) on stdout and exit 2, with nothing on stderr. Starts no environment, calls no model, takes no lock and appends no event.',
      'Optional params and alternatives: a param is required unless its name ends in `?` in the SEED.md (`closed?:`), and `one-of: [a, b]` makes the members alternatives, of which at most one is set. The params call leaves an optional param empty rather than writing `none`, `0` or `n/a`. A seed written before this carries no `?`, so every param of it is now required, and a description saying `left out, …` no longer makes it optional: mark the param `name?:` where leaving it out is meant. `seed list` and `seed show` print an optional param with its `?`.',
    ],
    examples: [
      'lingtai seed list',
      'lingtai seed show empty-cart',
      'lingtai seed run "a signed-in admin with two open orders"',
      'lingtai seed run "an empty cart" --name empty-cart --env web',
      'lingtai seed write "a signed-in admin with two open orders"',
      'lingtai seed merge admin-with-orders',
    ],
  }),
] as const

export type CommandName = (typeof COMMANDS)[number]['name']

const NAMES: readonly string[] = COMMANDS.map((c) => c.name)

export function isCommand(name: string | undefined): name is CommandName {
  return name !== undefined && NAMES.includes(name)
}

export function definitionOf(name: CommandName): CommandDefinition {
  return COMMANDS.find((c) => c.name === name) as CommandDefinition
}

/** `lingtai daemon` is what a supervisor logs, so only a plain `lingtai start` goes quiet (#766). */
export function startIsVerbose(name: 'start' | 'daemon', flag: boolean): boolean {
  return name === 'daemon' || flag
}
