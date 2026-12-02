/**
 * Every word the English front page says, in the order the page says them (#1662).
 *
 * The page and its components take this as a prop, so a second language is a second object of the same
 * shape and not a second copy of every component. Data is not here: ticket titles, numbers, dates, the
 * board snapshot, `books.json`, command lines, file names, hosts, hrefs, ids and class names stay in the
 * components. A value is a string, a list or object of strings, a list of `Part`s where a sentence has
 * markup inside it, or — only for a server component — a function that returns a string. Nothing here is
 * a `'use client'` import and nothing here is JSX, so a client component can be handed a piece of it.
 *
 * The slogan and the hero intro are agreed copy (ADR 0112 §20): moved here unchanged.
 */

/** A sentence with markup inside it: plain text, or one of these wrapped around some text. */
export type Part =
  | string
  | { b: string }
  | { code: string }
  | { em: string }
  | { accent: string }
  | { p: string }
  | { bad: string }
  | { ok: string }
  | { dim: string }

type PathCopy = { chip: string; say: string; what: string; bound: string; ext?: string }

const en = {
  hero: {
    kicker: 'For Claude Code, Codex and Copilot',
    title: 'Agents do the work. Lingtai keeps the books.',
    lede: 'The agent writes the change. Your checks and an AI review decide whether it lands — and every ticket ends in a receipt you can check.',
    installNote: 'macOS and Linux · runs on your machine · no signup',
    setup: 'Set up Lingtai',
    watch: 'Watch an example',
    film: '▶ The film, 2:11',
  },

  copyCommand: {
    label: 'Copy the install command',
    copy: 'Copy',
    copied: 'Copied',
    announce: 'Copied to clipboard',
  },

  shots: {
    tablist: 'Screenshots of the board',
    dialog: 'Full page screenshot',
    previous: 'Previous screenshot',
    next: 'Next screenshot',
    close: 'Close',
    items: {
      board: { tab: 'Board', caption: 'The board — queued, running, waiting on you, landed' },
      task: { tab: 'Task', caption: 'One ticket — every step, the review, what it cost' },
      landed: { tab: 'Landed', caption: "Landed — what changed, with the AI review's summary" },
      report: { tab: 'Report', caption: 'Report — how the work converges and what it cost' },
    },
  },

  film: {
    kicker: 'Film · 2:11 · narrated',
    title: 'One ticket, filed to landed.',
    frameTitle: 'Lingtai — the film',
    play: 'Play',
    playLabel: 'Play the film (2:11, starts muted with subtitles)',
  },

  replay: {
    kicker: 'Replay',
    tag: 'ILLUSTRATION',
    title: 'You slept. It shipped.',
    sub: 'Three things went wrong overnight. Lingtai handled every one. Scroll down; the receipt beside it fills in one step at a time.',
    scenes: [
      {
        time: '22:40 · YOU',
        title: 'You file a ticket and go to bed. The agent starts in a sandbox.',
        term: [{ p: '$' }, ' lingtai start   taking #1 · sandboxed · 3 files changed'] as Part[],
      },
      {
        time: '22:58 · LINGTAI',
        title: 'Tests broke → auto-fixed.',
        term: [{ bad: '✗' }, ' expected "6 min read"   ', { dim: 'rule' }, ' · fix round 1 ', { ok: '✓' }] as Part[],
      },
      {
        time: '23:20 · LINGTAI',
        title: 'AI review found a bug → auto-fixed.',
        term: [
          { bad: '✗' },
          ' rounds 5.4 minutes up to 6   ',
          { dim: 'one look' },
          ' · fix round 2 ',
          { ok: '✓' },
        ] as Part[],
      },
      {
        time: '03:12 · LINGTAI',
        title: 'Someone else changed main → auto-combined.',
        term: [
          { bad: '✗' },
          ' conflict in ChapterMeta.tsx   ',
          { dim: 'one look' },
          ' · combined ',
          { ok: '✓' },
          ' tests ',
          { ok: '✓' },
          ' review ',
          { ok: '✓' },
        ] as Part[],
      },
      {
        time: '07:31 · YOU',
        title: 'You wake up to a receipt. It landed at 03:20, on its own.',
        term: [
          { ok: '✓' },
          ' merged agent/1 → main 03:20   ',
          { dim: 'handled for you' },
          ' · 3 problems · 0 needed you',
        ] as Part[],
      },
    ],
    receipt: {
      aside: 'The receipt for this ticket, filling in as you scroll',
      label: 'LINGTAI / ENGINEERING RECEIPT',
      issue: 'ISSUE #1 · CHAPTER-GARDEN',
      tag: 'ILLUSTRATION',
      stamp: 'LANDED',
      costLabel: 'RECORDED COST',
      rows: {
        impl: 'Implementation',
        checks: 'Tests',
        review: 'AI review',
        main: 'Main moved',
        merged: 'Merged',
        handled: 'Handled for you',
      },
      values: {
        combined: '✓ auto-combined, re-tested',
        fixed: '✗ → ✓ auto-fixed',
        impl: '3 files changed',
        merged: '03:20, on its own',
        handled: '3 problems · 0 needed you',
      },
      steps: [
        { status: 'Queued', hint: 'Scroll down to fill in the receipt.' },
        { status: 'Taken · 22:40', hint: 'The agent picked up the ticket.' },
        { status: 'Fix round 1', hint: 'Tests failed. Fixed on its own.' },
        { status: 'Fix round 2', hint: 'The AI review found a bug. Fixed on its own.' },
        { status: 'Main moved', hint: 'Main moved. Combined and re-tested.' },
        { status: '✓ Landed', hint: 'Landed. Click a line to see that step.' },
      ],
    },
  },

  sandbox: {
    kicker: 'Security · from v0.14.0',
    title: 'Every run is sandboxed.',
    accent: 'Your keys stay yours.',
    sub: 'Claude Code, Codex, Copilot and your checks run in one sandbox, so you can leave it overnight.',
    labels: ['No keys', 'Allowlisted network', 'Refusals on the ticket'],
    small: ['On for new projects · one ', { code: 'sandbox' }, ' block in the recipe.'] as Part[],
    link: 'What an agent can touch →',
    side: ['Telemetry hosts such as ', { code: 'sentry.io' }, ' are refused but not listed.'] as Part[],
    shield: {
      label:
        "A shield around the agent's run; the hosts on the allowlist are reached from it, and the keys and config on the machine stay outside it",
      title: '#42 · ATTEMPT 1',
      writes: 'writes',
      checks: 'checks',
      reviews: 'reviews',
      worktree: 'IN ITS WORKTREE',
      allowlist: '+ your allowlist',
      blocked: '+ blocked by default',
      stopped: 'stopped by the sandbox',
      allowed: 'on the allowlist',
      tag: 'ILLUSTRATION',
    },
  },

  why: {
    kicker: 'The first question',
    title: 'Why not just give the agent the issue?',
    sub: [
      'You can — then you drive it, ',
      { b: 'prompt after prompt' },
      ', and check its work yourself. With Lingtai you ',
      { b: 'file the ticket' },
      '; it runs the rest and hands you a receipt.',
    ] as Part[],
    alone: {
      tag: 'THE AGENT ALONE',
      file: 'You file a ticket…',
      open: '● Open',
      type: '…then type prompt after prompt',
      then: 'You wait for each answer, decide what to ask next, and type it — five times for one small change.',
    },
    prompts: [
      {
        ask: 'Read issue #1 with gh, make a branch, and implement it.',
        reply: 'Done — I added a ReadingTime component.',
      },
      { ask: 'Run the tests and fix anything that fails.', reply: 'One failed; fixed. 42 passed.' },
      { ask: 'Review your change for bugs and edge cases.', reply: 'Found one: it rounds down. Fixed.' },
      { ask: 'main moved. Rebase and fix the conflicts.', reply: 'Rebased; one conflict in ChapterMeta, resolved.' },
      { ask: 'Run the tests again, then open a PR.', reply: 'Tests pass. PR opened.' },
    ],
    vs: 'vs',
    with: {
      tag: 'WITH LINGTAI',
      rules: '+ your rules',
      file: 'You file one ticket',
      built: 'Lingtai builds it, tests it, has an AI review it, and fixes problems on its own.',
      seeAbove: 'See it above ↑',
      you: 'You: nothing, until it needs a decision.',
    },
    ledger: {
      top: 'LINGTAI / THE DIFFERENCE',
      caption: 'The agent alone, and with Lingtai',
      alone: 'Claude Code · Codex · Copilot alone',
      with: 'With Lingtai',
      rows: [
        {
          key: "Who says it's done",
          alone: 'The agent, running its own checks',
          lingtai: 'Your checks, run apart from the agent, a second AI review — your OK only if you turn it on',
        },
        {
          key: 'The workflow',
          alone: 'Skills and prompts you write, and keep working',
          lingtai: 'Built in: steps you set once in a recipe. Your skills still work — for the task, not the process.',
        },
        {
          key: 'When something breaks',
          alone: 'It stops and asks you what to do — even for things it could fix itself.',
          lingtai: 'A router picks the fix: a rule for most, one quick AI look for some, you only when it must.',
          see: 'See how ↓',
        },
        { key: 'Rules', alone: 'Usually in the repo it can edit', lingtai: 'Outside anything it can edit' },
        {
          key: 'Sandbox',
          alone: 'Can read your keys and logins',
          lingtai: 'Sandboxed: keys unreadable, network allowlisted',
        },
        { key: 'After a crash', alone: 'Depends on your session', lingtai: 'Saved; it carries on after a restart' },
        { key: 'Cost', alone: "Your provider's dashboard", lingtai: 'Per ticket, with a daily limit' },
        { key: 'Record', alone: 'The chat transcript', lingtai: 'Every step recorded, and a receipt' },
      ] as { key: string; alone: string; lingtai: string; see?: string }[],
    },
  },

  failurePaths: {
    title: 'Here is what happens when something breaks.',
    legend: {
      rule: { bold: 'A rule', rest: ' handles most of it, free' },
      look: { bold: 'one quick AI look', rest: ' handles some, for cents' },
      you: { bold: 'you', rest: ' see only what needs a decision' },
      sep: ' · ',
      end: '. Every path has a limit.',
    },
    note: "here's how",
    lanes: { rule: 'Rule', look: 'One look', you: 'You' },
    items: {
      api: {
        chip: 'API down at 3am',
        say: 'The API went down at 3am',
        what: 'It saved the half-done work, waited a minute, and redid the step from there. You never heard about it.',
        bound: 'At most 3 tries, after 1, 5, then 15 minutes. Then it asks you.',
        ext: 'Still down after the third wait? It stops, says which limit ran out and how many times it tried, and waits for you. The saved work is still there.',
      },
      flaky: {
        chip: 'A flaky test',
        say: 'A test is flaky',
        what: 'Your checks went red. It ran them again on the same code, at once: green. It carried on, and noted the flaky test for you to look at later.',
        bound: 'One rerun only. Red twice means it is real, so the agent fixes it.',
        ext: 'Red twice: the agent fixes the code on top of its own work, up to 6 times. Still red: one closer look, then it asks you. If the approach looks wrong, it starts over from main instead, at most twice.',
      },
      review: {
        chip: 'AI review found a bug',
        say: 'AI review found a bug',
        what: 'One quick look named the lines to change. The agent fixed them on top of its own work, and your checks and the review ran again.',
        bound: 'Up to 6 fixes. Then a fresh start, at most twice, or it asks you.',
        ext: 'Six fixes and still refused? One closer look. If the approach looks wrong, it starts over from main with a note on why, at most twice. Otherwise it stops and asks you.',
      },
      unclear: {
        chip: 'An unclear ticket',
        say: 'The ticket is unclear',
        what: 'It stopped before guessing and asked you. Your answer went into the ticket, and it carried on from where it paused.',
        bound: 'Up to 5 stops per ticket. Then it waits for you to decide.',
        ext: 'After 5 stops on one ticket it stops asking. You edit the ticket, close it, or give it another go. The agent never answers for you.',
      },
      big: {
        chip: 'A ticket too big',
        say: 'The ticket is too big',
        what: 'It ran out of time. One quick look split it into 3 tickets that run in order. When all three landed, your ticket checked its own list, line by line, and closed.',
        bound: 'Split once per ticket, into at most 8. A part that is still too big comes to you.',
        ext: 'A part ran out of time too. It is not split again: it stops and asks you how to cut it. The parts already landed stay landed.',
      },
      main: {
        chip: 'Main moved',
        say: 'Someone else changed main',
        what: 'Someone merged into main. It merged the new main into its work and ran your checks again, then landed.',
        bound: 'Up to 10 merges per try. Then it asks you.',
        ext: 'Main moved 10 times under one ticket. That is rare; it stops and asks you whether to try again.',
      },
      limit: {
        chip: 'Claude limit ran out',
        say: 'My Claude limit ran out',
        what: 'Nothing could start, so nothing was spent. It waited for your limit to reset, then carried on from the same place.',
        bound: 'Nothing to count: waiting is free. A limit with no reset, like a monthly cap, waits for you.',
      },
    } as Record<'api' | 'flaky' | 'review' | 'unclear' | 'big' | 'main' | 'limit', PathCopy>,
    ask: {
      status: 'WAITING ON YOU · 1 QUESTION',
      question: 'How are part minutes shown?',
      round: 'Round up: 4.2 minutes shows "5 min read"',
      suggested: 'SUGGESTED',
      nearest: 'Round to the nearest: "4 min read"',
      under: 'Under one minute shows "< 1 min read"',
      own: 'Or write your own answer.',
      send: 'Send answer',
      caption:
        'Up to 5 questions at a time, 2 to 4 choices each, the suggested one first. Each choice says what the agent will do.',
    },
    table: {
      when: 'When',
      who: 'Who handles it',
      what: 'What happens',
      limit: 'Limit, and past it',
      edge: 'If the quick look itself fails, it asks once more, then hands it to you and says so.',
    },
    stage: {
      pick: 'Pick a failure',
      title: 'The path this failure takes',
      endsAt: 'It ends at ',
      stopsAt: 'Past the limit, it stops at ',
      more: 'And if it keeps happening? →',
      nothingMore: 'Nothing to repeat here: waiting costs nothing, and it resumes at the reset on its own.',
      laneName: ['Rule', 'One look', 'You'] as [string, string, string],
      laneSub: [
        ['Free.', 'No AI decides.'],
        ['One quick look,', 'cents.'],
        ['Only when', 'it must.'],
      ] as [string[], string[], string[]],
      labels: {
        redAgain: 'red again',
        agentFixesOnTop16: 'agent fixes on top · 1–6',
        stillRed: 'still red',
        closerLook: 'closer look',
        asksYou: 'asks you',
        stillRefused: 'still refused',
        stopsAsking5Of5: 'stops asking · 5 of 5',
        stillMoving: 'still moving',
        working: 'working',
        apiDown: 'API down',
        workSaved: 'work saved',
        wait1Min: 'wait 1 min',
        redoFromSave: 'redo from save',
        checksReview: 'checks ✓ review ✓',
        landed: 'landed',
        wait5Min: 'wait 5 min',
        wait15Min: 'wait 15 min',
        downAgain: 'down again',
        asksYou3Of3Used: 'asks you · 3 of 3 used',
        checksRed: 'checks red',
        rerunAtOnce: 'rerun at once',
        flakyTestNoted: 'flaky test noted',
        reviewOk: 'review ✓',
        reviewABug: 'review: a bug',
        namesTheLines: 'names the lines',
        fixOnTop: 'fix on top',
        planning: 'planning',
        ticketUnclear: 'ticket unclear',
        asksYou1Question: 'asks you 1 question',
        youAnswered: 'you answered',
        carriesOn: 'carries on',
        outOfTime: 'out of time',
        splitInto3: 'split into 3',
        yourTicketWaits: 'your ticket waits',
        backTogether: 'back together',
        checksItsOwnList: 'checks its own list',
        l2TooBigToo: '#2 too big too',
        asksYouSplitOnce: 'asks you · split once',
        someoneMergedToMain: 'someone merged to main',
        mergedIn: 'merged in',
        checksAgain: 'checks again ✓',
        queued: 'queued',
        limitReached: 'limit reached',
        waitsForReset0: 'waits for reset · $0',
        resumesHere: 'resumes here',
        asksAgain: 'asks again',
      } as Record<string, string>,
    },
  },

  mode: {
    kicker: 'One person, or a team',
    title: ['You decide when ', { code: 'main' }, ' moves.'] as Part[],
    sub: [
      { code: 'lingtai init' },
      ' asks ',
      { em: 'Does anyone else work on this repository?' },
      ' Press Enter for team — the default, even when it is only you.',
    ] as Part[],
    solo: {
      name: 'Solo',
      promise: 'Each ticket lands on main by itself.',
      cap: 'checks and an AI review pass → it lands, and the ticket closes',
      reviewKey: 'You review',
      review: 'nothing per ticket — your checks and the review decide',
      forKey: 'For',
      for: 'just you, on a project whose checks you trust',
    },
    team: {
      name: 'Team',
      tag: 'default',
      promise: 'Tickets gather on your branch. main moves when you merge one PR.',
      branch: 'your branch',
      box: 'one PR · 3 tickets',
      cap: 'landed, nobody watching',
      merge: 'you merge',
      reviewKey: 'You review',
      review: 'one PR, as you would a colleague’s',
      forKey: 'For',
      for: 'any shared repository, and a main with one merge commit per PR',
    },
    day: {
      title: 'A day in team mode',
      link: 'How team mode works →',
      take: { name: 'Take', text: 'An issue assigned to you is taken. Nobody else’s.' },
      land: { name: 'Land', text: 'Checks and review pass; it lands on your branch.' },
      submit: { name: 'Submit', text: 'Lingtai writes the PR’s title and summary.' },
      merge: { name: 'Merge', text: 'You merge it on GitHub, with a merge commit.' },
      change: [
        { b: 'Want a change?' },
        ' ',
        { em: 'New pr-fix ticket' },
        ' on the PR page — another commit on the same PR.',
      ] as Part[],
      red: [{ b: 'CI red?' }, ' Fix it, then ', { code: 'lingtai pr retry' }, '.'] as Part[],
    },
  },

  faq: {
    title: 'Common questions',
    approve: {
      q: 'Can I approve before it merges?',
      a: 'Yes. Turn on approval in the recipe and it waits for one click before it lands. It is off by default: your tests and the AI review decide.',
    },
    cases: { q: 'What does it do in each case?' },
    breaks: {
      q: 'Will it break main?',
      a: "Nothing lands until your checks and the AI review pass. If main is already broken, it stops and tells you, instead of spending money on a bug that isn't its own.",
    },
    bill: {
      q: 'Will it run up a bill?',
      a: 'Every paid call is recorded. Set a daily limit and it pauses when the limit is reached, until midnight or until you resume it.',
    },
    restart: {
      q: 'What if my laptop restarts at 3am?',
      a: 'Nothing is lost. Its commits are saved on a branch, and the next run carries on from there.',
    },
    weaken: {
      q: 'Can it weaken its own checks?',
      a: "No. Your rules live outside the repository the agent edits, so it can't change them.",
    },
  },

  books: {
    kicker: 'The work, in the open',
    title: 'Lingtai builds Lingtai. Open its books.',
    intro: {
      before: 'Every ticket it finished on its own repository this month, ',
      between: ' → ',
      after: '. Nothing left out.',
    },
    realData: '● REAL DATA',
    real: '● REAL',
    totalLabel: 'issues closed by its own merges',
    since: (since: string, asOf: string) => `since ${since} · as of ${asOf}`,
    finished: (n: number) => `${n} tickets finished`,
    onceEach: 'each ticket counted once, however many tries it took',
    landed: (n: number) => `${n} landed`,
    closed: (n: number) => `${n} closed without landing`,
    closedBy: ' — by a person',
    open: (n: number) => `${n} still open`,
    openAt: ' at the end of the window',
    fixRoundsLabel: 'landed with 0 or 1 fix round',
    median: (v: string) => `median ${v}`,
    neededFive: (v: string) => `${v} needed 5 or more`,
    costLabel: 'median cost per landed ticket',
    mean: (v: string) => `mean ${v}`,
    under90: (v: string) => `90% under ${v}`,
    estimates: 'includes estimates',
    unpriced: (n: number) => `${n} runs could not be priced`,
    machineLabel: 'median machine time',
    machineNote: 'while agents and checks were running, not while waiting for you',
    elapsedLabel: 'median from start to landed',
    withinHour: (v: string) => `${v} within an hour`,
    waited: (v: string) => `${v} waited for a person`,
    moneyHead: (usd: string) => `What the ${usd} pays for`,
    moneyNote: 'the AI model calls made for the ticket — not your CI, your machine or your time',
    purposes: {
      Work: { label: 'Work', rest: 'writing the code, and the AI review' },
      Answering: { label: 'Fixes', rest: 'after failed checks or a refused review' },
      Triage: { label: 'Triage', rest: 'telling you why it stopped' },
      Judge: { label: 'Judging', rest: '' },
      Discussion: { label: 'Discussion', rest: '' },
      Pr: { label: 'Pull requests', rest: 'resolving a conflict with main, and reviewing it' },
    } as Record<string, { label: string; rest: string }>,
    units: { min: 'min', h: 'h' },
    times: { once: 'once', twice: 'twice', many: (n: string) => `${n} times` },
    receiptLabel: 'LINGTAI / ENGINEERING RECEIPT',
    receiptRows: { fixRounds: 'Fix rounds', machine: 'Machine time', asked: 'Asked you', attempts: 'Attempts' },
    stamps: { typical: 'TYPICAL', landed: 'LANDED', notLanded: 'NOT LANDED' },
    landedStatus: '✓ Landed',
    closedStatus: 'Closed',
    openStatus: 'Open',
    medianTicket: {
      issue: 'THE MEDIAN TICKET',
      title: (landed: number) => `1 of ${landed} landed`,
      costLabel: 'MEDIAN COST',
      note: "medians, from Lingtai's log",
    },
    ticket: {
      issue: (n: number) => `ISSUE #${n}`,
      percentile: (p: number) => `${p}TH PERCENTILE BY COST`,
      costLabel: 'COST',
      note: "from Lingtai's log",
      stillOpen: 'still open at the end of the window',
      link: (n: number) => `Open #${n} →`,
    },
    repro: { lead: 'Reproduce it:', tail: '. The one total above is counted from GitHub.' },
  },

  setup: {
    kicker: 'Start',
    title: 'Three steps to your first receipt.',
    tutorial: 'The tutorial →',
    install: 'Install and init',
    ticket: 'Write one ticket',
    ticketNote: [
      'A GitHub issue with a kind label, or ',
      { code: 'lingtai ticket new' },
      ' on a local project.',
    ] as Part[],
    start: 'Start',
  },

  edges: {
    text: 'Runs on one machine · not yet 1.0 —',
    link: "what it needs, and what it doesn't do yet →",
  },

  /** The link preview's own words; it has no props, so it imports `HOME_COPY.en`. */
  og: {
    alt: 'Lingtai — agents do the work, Lingtai keeps the books',
    wordmark: 'Lingtai',
    kicker: 'FOR CLAUDE CODE AND CODEX',
    slogan: 'Agents do the work. Lingtai keeps the books.',
  },

  /** What the snapshot board says when no snapshot was taken. */
  snapshot: {
    none: 'No public board snapshot in this build.',
    before: 'The site does not invent work or numbers. Build beside a configured event store with',
    after: 'to publish a dated, privacy-filtered view.',
  },
}

export type HomeCopy = typeof en

export const HOME_COPY = { en }
