import { prStream, ticketStream } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import type { EventStore } from '@lingtai/event-store/store'
import type { GitHubClient, Issue, Label } from '@lingtai/github'
import { recordPrNumber } from '@lingtai/project/test/pr-numbers'
/**
 * Discovery, and the queue it feeds.
 *
 * `considerIssue` is pure, so most of the rules are testable without a database
 * or a network. `runnableNow` gets the real store anyway, because "it appends
 * nothing" is a claim about the log rather than about a return value.
 */
import type { AssigneeRule, QueueSettings } from '@lingtai/recipe'
import { beforeAll, describe, expect, it } from 'vitest'

import {
  blockersLanded,
  blockersUnread,
  type BlockerRead,
  rankedKinds,
  considerIssue,
  DEPENDENCIES_UNREAD,
  dependenciesUnread,
  kindOf,
  passedOver,
  runnableNow,
  type TicketSource,
} from '../src/index.ts'

/**
 * **The four values and not a recipe**, since `#269`: `considerIssue` and
 * `runnableNow` take `queue:`'s own block, and `queueOf` in `@lingtai/recipe` is
 * what a caller holding a recipe asks for one.
 *
 * `documentation` is in `kinds` on purpose: it is not a member of any enum, and
 * before #76 a recipe naming it did not parse at all — which took the two `bug`s
 * down with it rather than the one label.
 */
const queue: QueueSettings = {
  kinds: ['bug', 'feature', 'documentation'],
  exclude: ['blocked', 'needs-design', 'agent:wip', 'agent:review'],
  backoff: '1h',
  // Written out because the block requires it: `both` is what an unwritten
  // `runtime.assignee` has always selected, and `queueOf` is where that is said.
  assignee: { take: 'all' },
}

/**
 * Labels are given here as names, and coloured only where a test is about the
 * colour. GitHub sends `{ name, color }` and `Issue` carries both (#85); a
 * fixture that made every case say so would put a colour in twenty-five
 * assertions that are about which *label* names a kind.
 *
 * `dependencies` defaults to *asked and clear* rather than to null. Null is a
 * GitHub that does not report dependencies at all (#131) and would make every
 * case here a degraded one; a repository that supports them and has no chain in
 * it sends two zeroes, which is what the other assertions are about.
 */
const issue = (over: Omit<Partial<Issue>, 'labels'> & { number: number; labels?: (string | Label)[] }): Issue => ({
  title: `issue ${over.number}`,
  body: '',
  state: 'open',
  url: `https://example.invalid/${over.number}`,
  dependencies: { blockedBy: 0, totalBlockedBy: 0 },
  assignees: [],
  milestone: null,
  parent: null,
  subIssues: null,
  ...over,
  labels: (over.labels ?? []).map((l) => (typeof l === 'string' ? { name: l, color: null } : l)),
})

const SOLO = { mode: 'solo', tickets: 'github' } as const

describe('kindOf', () => {
  const kinds = ['bug', 'tech-debt', 'documentation']

  it('reads the kind from a label, however it is cased or spaced', () => {
    expect(kindOf(issue({ number: 1, labels: ['Bug'] }), kinds)).toBe('bug')
    expect(kindOf(issue({ number: 2, labels: ['tech debt'] }), kinds)).toBe('tech-debt')
  })

  /**
   * The whole of #76 in one assertion. `documentation` was not in the core's
   * `WorkKind` enum, and a recipe that named it did not fail to take
   * documentation — it failed to resolve, so the project offered nothing at all.
   */
  it('takes any label the recipe names, not a vocabulary of its own', () => {
    expect(kindOf(issue({ number: 3, labels: ['documentation'] }), kinds)).toBe('documentation')
    expect(kindOf(issue({ number: 4, labels: ['chore'] }), ['chore'])).toBe('chore')
  })

  it('is null for a label the recipe does not name, rather than guessing', () => {
    // Guessing the first kind would put every unclassified issue at the front
    // of a queue whose priority order is by kind. `enhancement` used to be in
    // the enum and is in no recipe here, which is the asymmetry #76 removed.
    expect(kindOf(issue({ number: 5, labels: ['enhancement'] }), kinds)).toBeNull()
    expect(kindOf(issue({ number: 6, labels: ['good first issue'] }), kinds)).toBeNull()
  })

  it("resolves an issue carrying two by the recipe's order, not the issue's", () => {
    expect(kindOf(issue({ number: 7, labels: ['documentation', 'bug'] }), kinds)).toBe('bug')
    expect(kindOf(issue({ number: 8, labels: ['documentation', 'bug'] }), ['documentation', 'bug'])).toBe(
      'documentation',
    )
  })
})

describe('considerIssue', () => {
  it('accepts an open issue of a wanted kind', () => {
    expect(considerIssue(issue({ number: 1, labels: ['bug'] }), queue, SOLO).skip).toBeNull()
  })

  /**
   * Another system's labels are refused *because the recipe says so*, not
   * because this file knows what `agent:` means. There used to be a hardcoded
   * rule here skipping the whole namespace, and it took `agent:followup` —
   * ready work an agent had filed — down with `agent:wip`.
   */
  it("refuses another system's labels when the recipe names them", () => {
    expect(considerIssue(issue({ number: 2, labels: ['bug', 'agent:wip'] }), queue, SOLO).skip).toBe('excluded-label')
    expect(considerIssue(issue({ number: 3, labels: ['bug', 'agent:review'] }), queue, SOLO).skip).toBe(
      'excluded-label',
    )
  })

  it('takes a label in that namespace the recipe did not name', () => {
    // `agent:followup` is not in the exclude list, so it is ordinary work. The
    // old rule would have skipped it for its prefix alone.
    expect(considerIssue(issue({ number: 5, labels: ['bug', 'agent:followup'] }), queue, SOLO).skip).toBeNull()
  })

  it("names the first exclude entry in the recipe's order and spelling", () => {
    const q = { ...queue, exclude: ['Needs-Design', 'agent:wip'] }
    const held = considerIssue(issue({ number: 6, labels: ['bug', 'agent:wip', 'needs-design'] }), q, SOLO)
    expect(held.label).toBe('Needs-Design')
    expect(considerIssue(issue({ number: 7, labels: ['bug'] }), q, SOLO).label).toBeNull()
    expect(considerIssue(issue({ number: 8, labels: [] }), q, SOLO)).toMatchObject({ skip: 'no-kind', label: null })
  })

  it("honours the recipe's own exclude list", () => {
    expect(considerIssue(issue({ number: 4, labels: ['bug', 'blocked'] }), queue, SOLO).skip).toBe('excluded-label')
    expect(considerIssue(issue({ number: 5, labels: ['bug', 'Needs-Design'] }), queue, SOLO).skip).toBe(
      'excluded-label',
    )
  })

  describe("Lingtai's own hold is built in", () => {
    const bare = { ...queue, exclude: [] }
    const held = { skip: 'excluded-label', label: 'lingtai:hold' }

    it('skips lingtai:hold with no exclude list, in any case', () => {
      expect(considerIssue(issue({ number: 20, labels: ['bug', 'lingtai:hold'] }), bare, SOLO)).toMatchObject(held)
      expect(considerIssue(issue({ number: 21, labels: ['bug', 'Lingtai:Hold'] }), bare, SOLO)).toMatchObject(held)
    })

    it('is a whole name: lingtai:followup is still taken', () => {
      expect(considerIssue(issue({ number: 22, labels: ['bug', 'lingtai:followup'] }), bare, SOLO).skip).toBeNull()
    })

    it('gives the same result when the recipe lists it too, spelled as Lingtai spells it', () => {
      const listed = { ...queue, exclude: ['Lingtai:Hold'] }
      expect(considerIssue(issue({ number: 23, labels: ['bug', 'lingtai:hold'] }), listed, SOLO)).toMatchObject(held)
    })
  })

  it("takes a label of the repository's own that no enum ever had", () => {
    expect(considerIssue(issue({ number: 9, labels: ['documentation'] }), queue, SOLO).skip).toBeNull()
  })

  it('skips a kind this project does not want, and says which reason', () => {
    // One reason, not two: with the recipe's `kinds` as the whole vocabulary
    // there is no difference between "unclassified" and "classified as
    // something this project does not take". `kind-not-wanted` named that gap
    // and the gap is gone (#76).
    expect(considerIssue(issue({ number: 6, labels: ['tech-debt'] }), queue, SOLO).skip).toBe('no-kind')
    expect(considerIssue(issue({ number: 7, labels: [] }), queue, SOLO).skip).toBe('no-kind')
    expect(considerIssue(issue({ number: 8, labels: ['bug'], state: 'closed' }), queue, SOLO).skip).toBe('closed')
  })

  /** #957: open sub-issues make an epic, whatever its labels; closed ones do not. */
  it('passes over an epic before it reads a label, and offers a ticket whose sub-issues are all closed', () => {
    const epic = { total: 7, completed: 5 }
    expect(considerIssue(issue({ number: 1, labels: ['bug'], subIssues: epic }), queue, SOLO).skip).toBe('epic')
    expect(considerIssue(issue({ number: 2, labels: ['bug', 'agent:hold'], subIssues: epic }), queue, SOLO).skip).toBe(
      'epic',
    )
    expect(
      considerIssue(issue({ number: 3, labels: ['bug'], subIssues: { total: 7, completed: 7 } }), queue, SOLO).skip,
    ).toBe(null)
    expect(
      considerIssue(issue({ number: 4, labels: ['bug'], subIssues: { total: 0, completed: 0 } }), queue, SOLO).skip,
    ).toBe(null)
    expect(considerIssue(issue({ number: 5, labels: ['bug'], subIssues: null }), queue, SOLO).skip).toBe(null)
    expect(considerIssue(issue({ number: 6, state: 'closed', subIssues: epic }), queue, SOLO).skip).toBe('closed')
  })

  /**
   * The whole of #131 in one assertion. On 2026-09-10 six tickets were released
   * together and `#123` — `tech-debt` — was taken ahead of the two `feature`
   * tickets it depended on, because the sort is kind then number and knows
   * nothing about a chain. The chain was written down in `#126`'s body, as a
   * table for people, which the queue cannot read.
   */
  it('passes over an issue an open one still blocks', () => {
    expect(
      considerIssue(
        issue({ number: 123, labels: ['bug'], dependencies: { blockedBy: 2, totalBlockedBy: 2 } }),
        queue,
        SOLO,
      ).skip,
    ).toBe('blocked-by')
  })

  /**
   * Groundwork that has landed is groundwork that exists. Holding a ticket for
   * a blocker GitHub has closed would hold it forever, and nothing would ever
   * remove the hold — the label it replaces was at least removable by hand.
   */
  it('is not held by a blocker that has closed, nor by an empty list', () => {
    expect(
      considerIssue(
        issue({ number: 124, labels: ['bug'], dependencies: { blockedBy: 0, totalBlockedBy: 2 } }),
        queue,
        SOLO,
      ).skip,
    ).toBeNull()
    expect(
      considerIssue(
        issue({ number: 125, labels: ['bug'], dependencies: { blockedBy: 0, totalBlockedBy: 0 } }),
        queue,
        SOLO,
      ).skip,
    ).toBeNull()
  })

  /**
   * Null is *GitHub said nothing*, not *nothing blocks it* — a plan that does
   * not expose dependencies. It degrades to the behaviour before this existed
   * rather than passing every ticket over; `runnableNow` is what says so.
   */
  it('takes an issue whose repository reports no dependencies at all', () => {
    expect(considerIssue(issue({ number: 126, labels: ['bug'], dependencies: null }), queue, SOLO).skip).toBeNull()
  })

  /**
   * A hold a person put on outranks a hold the chain puts on: `agent:hold` is
   * somebody's decision and stays until they take it off, while a blocker
   * clears itself. Saying the more permanent one is saying the one to act on.
   */
  it('names the excluded label rather than the blocker when an issue carries both', () => {
    expect(
      considerIssue(
        issue({
          number: 127,
          labels: ['bug', 'blocked'],
          dependencies: { blockedBy: 1, totalBlockedBy: 1 },
        }),
        queue,
        SOLO,
      ).skip,
    ).toBe('excluded-label')
  })
})

/**
 * Whose work a ticket is, read off the assignee (0046 §2, #181) — and never off
 * `lingtai:working`, which says a machine is running it and decides nothing.
 */
describe('the assignee', () => {
  const as = (assignee: AssigneeRule): QueueSettings => ({ ...queue, assignee })
  const alices = issue({ number: 181, labels: ['bug'], assignees: ['alice'] })
  const mine = issue({ number: 182, labels: ['bug'], assignees: ['Bob'] })
  const nobodys = issue({ number: 183, labels: ['bug'] })

  it("is not offered under `mine` when it is somebody else's, and is under `both`", () => {
    expect(considerIssue(alices, as({ login: 'bob', take: 'mine' }), SOLO).skip).toBe('assigned-elsewhere')
    expect(considerIssue(alices, as({ login: 'bob', take: 'all' }), SOLO).skip).toBeNull()
  })

  /** Unassigned work is taken by default — what the queue did before, and what somebody alone expects. */
  it('offers everything when the machine says nothing', () => {
    for (const i of [alices, mine, nobodys]) expect(considerIssue(i, queue, SOLO).skip).toBeNull()
  })

  it("under `mine`, takes only this login's, compared as GitHub does, without case", () => {
    const rule = as({ login: 'bob', take: 'mine' })
    expect(considerIssue(mine, rule, SOLO).skip).toBeNull()
    expect(considerIssue(nobodys, rule, SOLO).skip).toBe('unassigned')
  })

  it("under `unassigned`, takes only nobody's", () => {
    const rule = as({ login: 'bob', take: 'unassigned' })
    expect(considerIssue(nobodys, rule, SOLO).skip).toBeNull()
    expect(considerIssue(alices, rule, SOLO).skip).toBe('assigned-elsewhere')
    expect(considerIssue(mine, rule, SOLO).skip).toBe('assigned-to-me')
  })

  /** With no login, whose an assigned issue is cannot be said — so it is not said to be somebody else's. */
  it('under `unassigned` with no login, passes over assigned work without naming whose', () => {
    const rule = as({ take: 'unassigned' })
    expect(considerIssue(nobodys, rule, SOLO).skip).toBeNull()
    expect(considerIssue(mine, rule, SOLO).skip).toBe('assigned')
    expect(considerIssue(alices, rule, SOLO).skip).toBe('assigned')
  })

  it("is checked after blocked-by, so a blocked issue of somebody else's reports the block", () => {
    const blocked = issue({
      number: 185,
      labels: ['bug'],
      assignees: ['alice'],
      dependencies: { blockedBy: 1, totalBlockedBy: 1 },
    })
    expect(considerIssue(blocked, as({ login: 'bob', take: 'mine' }), SOLO).skip).toBe('blocked-by')
  })

  /** A stale label misinforms and blocks nobody. */
  it('does not read `lingtai:working`, under any setting', () => {
    const working = issue({ number: 184, labels: ['bug', 'lingtai:working'] })
    expect(considerIssue(working, as({ take: 'all' }), SOLO).skip).toBeNull()
    expect(considerIssue(working, as({ take: 'unassigned' }), SOLO).skip).toBeNull()
  })

  it('is counted on the line `lingtai status` prints, beside the other reasons', async () => {
    const found = await runnableNow({
      selection: SOLO,
      client: fakeClient([alices, mine, nobodys]),
      queue: as({ login: 'bob', take: 'mine' }),
    })
    expect(found.runnable.map((r) => r.ref)).toEqual(['182'])
    expect(passedOver(found.skipped)).toBe('2 passed over — assigned-elsewhere 1, unassigned 1')
  })
})

describe('what a pass says it did not take', () => {
  /** `lingtai status` and the board's Queued column both print this line (#131). */
  it('counts each reason by name, most first', () => {
    expect(
      passedOver([
        {
          ref: 1,
          reason: 'excluded-label',
          label: 'agent:wip',
          title: 't',
          kind: null,
          blockedBy: null,
          parent: null,
          subIssues: null,
        },
        {
          ref: 2,
          reason: 'no-kind',
          label: null,
          title: 't',
          kind: null,
          blockedBy: null,
          parent: null,
          subIssues: null,
        },
        {
          ref: 3,
          reason: 'excluded-label',
          label: 'agent:wip',
          title: 't',
          kind: null,
          blockedBy: null,
          parent: null,
          subIssues: null,
        },
        {
          ref: 4,
          reason: 'blocked-by',
          label: null,
          title: 't',
          kind: null,
          blockedBy: null,
          parent: null,
          subIssues: null,
        },
      ]),
    ).toBe('4 passed over — excluded-label 2, blocked-by 1, no-kind 1')
    expect(passedOver([])).toBeNull()
  })

  /**
   * Said about the issues it is true of. One issue GitHub sent no summary for
   * is not a repository that reports no dependencies: saying *nothing is held
   * by a blocker* beside a `blocked-by 1` for another issue on the same pass
   * would be two claims that cannot both be true.
   */
  it('names the unsummarised issues when GitHub summarised the rest', () => {
    expect(dependenciesUnread([], 3)).toBeNull()
    expect(dependenciesUnread([4, 5], 2)).toBe(DEPENDENCIES_UNREAD)
    expect(dependenciesUnread([7], 3)).toBe('GitHub sent no dependency summary for #7 — it is not held by a blocker')
    expect(dependenciesUnread([7, 9], 3)).toBe(
      'GitHub sent no dependency summary for #7, #9 — they are not held by a blocker',
    )
  })
})

// ---------------------------------------------------------------- live ----

/**
 * A fresh project per test. They share one `events` table and one `queue`, so a
 * test that asserted on "the queue" would be asserting on its neighbours' rows
 * too — which is exactly how it failed the first time.
 */
const projects = new Set<string>()
function newProject(): string {
  const p = `esctest${crypto.randomUUID().slice(0, 6)}`
  projects.add(p)
  return p
}

/** A client that answers from a fixed set of issues. */
function fakeClient(issues: Issue[], project = 'esctest'): GitHubClient {
  return {
    owner: 'steven-zhc',
    repo: project,
    installation: {
      id: 1,
      permissions: {},
      account: 'steven-zhc',
      repositorySelection: 'selected',
      htmlUrl: null,
      appSlug: null,
    },
    request: async () => {
      throw new Error('not used')
    },
    // Throws rather than returning a dummy: these tests clone from a local path
    // and must never authenticate. If something starts asking for a token, the
    // test should say so loudly rather than quietly succeed with a fake one.
    token: async () => {
      throw new Error('not used')
    },
    defaultBranch: async () => 'develop',
    fileAt: async () => null,
    refSha: async () => '0'.repeat(40),
    branchExists: async () => false,
    createBranch: async () => {},
    matchingRefs: async () => [],
    deleteRef: async () => {
      throw new Error('no writes in this test')
    },
    listOpenIssues: async () => issues,
    addSubIssue: async () => {
      throw new Error('not used')
    },
    listSubIssues: async () => {
      throw new Error('not used')
    },
    addBlockedBy: async () => {
      throw new Error('not used')
    },
    listBlockedBy: async () => {
      throw new Error('not used')
    },
    withRateLimited: () => {
      throw new Error('not used')
    },
    comment: async () => {
      throw new Error('no writes in this test')
    },
    setLabels: async () => {
      throw new Error('no writes in this test')
    },
    removeLabel: async () => {
      throw new Error('no writes in this test')
    },
    createLabel: async () => 'created',
    addLabels: async () => {
      throw new Error('no writes in this test')
    },
    updateBody: async () => {
      throw new Error('no writes in this test')
    },
    createIssue: async () => {
      throw new Error('no writes in this test')
    },
    listIssuesSince: async () => issues,
    editComment: async () => {},
    closeIssue: async () => {},
    getIssue: async (n) => issues.find((i) => i.number === n) ?? issue({ number: n }),
  }
}

let store: EventStore

beforeAll(() => {
  store = createMemoryEventStore()
})

describe('runnableNow', () => {
  /**
   * Nothing is appended and nothing is stored. What is runnable is what GitHub
   * lists that the recipe will take, returned to the caller — so the assertion
   * is about the answer, and the next one is about the log staying empty.
   */
  it('reports what is runnable and explains every issue it passed over', async () => {
    const PROJECT = newProject()
    const issues = [
      issue({ number: 101, labels: ['bug'], title: 'a race in the importer' }),
      issue({ number: 102, labels: ['feature'] }),
      issue({ number: 103, labels: ['bug', 'agent:wip'] }),
      issue({ number: 104, labels: [] }),
    ]

    const result = await runnableNow({ selection: SOLO, client: fakeClient(issues, PROJECT), queue })

    expect(result.runnable.map((r) => r.ref)).toEqual(['101', '102'])
    expect(result.runnable[0]).toEqual({
      ref: '101',
      title: 'a race in the importer',
      kind: 'bug',
      parent: null,
      subIssues: null,
    })
    expect(result.skipped).toEqual([
      {
        ref: 103,
        reason: 'excluded-label',
        label: 'agent:wip',
        title: 'issue 103',
        kind: 'bug',
        blockedBy: 0,
        parent: null,
        subIssues: null,
      },
      {
        ref: 104,
        reason: 'no-kind',
        label: null,
        title: 'issue 104',
        kind: null,
        blockedBy: 0,
        parent: null,
        subIssues: null,
      },
    ])
  })

  /**
   * The dependent ticket is passed over **by name**, and the ones it waits on
   * are offered — which is the order #131 says the queue got wrong. It is one
   * more reason in the list `lingtai status` and the board already count, so a
   * ticket nothing will take is a number on a line rather than silence
   * (0016 §4).
   *
   * It costs no request. `issue_dependencies_summary` is on the object the
   * listing already fetched, exactly as the label colour is.
   */
  it('offers the groundwork and passes over the ticket that waits on it', async () => {
    const PROJECT = newProject()
    const issues = [
      issue({ number: 121, labels: ['feature'] }),
      issue({ number: 122, labels: ['feature'] }),
      issue({ number: 123, labels: ['bug'], dependencies: { blockedBy: 2, totalBlockedBy: 2 } }),
    ]

    const result = await runnableNow({ selection: SOLO, client: fakeClient(issues, PROJECT), queue })

    expect(result.runnable.map((r) => r.ref)).toEqual(['121', '122'])
    expect(result.skipped).toEqual([
      {
        ref: 123,
        reason: 'blocked-by',
        label: null,
        title: 'issue 123',
        kind: 'bug',
        blockedBy: 2,
        parent: null,
        subIssues: null,
      },
    ])
    expect(result.dependenciesUnread).toBeNull()
  })

  /**
   * Degraded, and *said*. A repository whose plan does not expose dependencies
   * never produces a `blocked-by`, which is indistinguishable from a repository
   * with no chains in it — the silence 0016 §4 refuses. The queue behaves
   * exactly as it did before this existed and one line explains why.
   */
  it('says so once when GitHub reports no dependencies, and holds nothing', async () => {
    const PROJECT = newProject()
    const issues = [
      issue({ number: 131, labels: ['bug'], dependencies: null }),
      issue({ number: 132, labels: ['feature'], dependencies: null }),
    ]

    const result = await runnableNow({ selection: SOLO, client: fakeClient(issues, PROJECT), queue })

    expect(result.runnable.map((r) => r.ref)).toEqual(['131', '132'])
    expect(result.skipped).toEqual([])
    expect(result.dependenciesUnread).toBe(DEPENDENCIES_UNREAD)
  })

  /**
   * One issue without a summary does not make the repository blind. The blocked
   * one is still passed over, the unsummarised one is offered as it would have
   * been before #131, and the sentence names it rather than claiming nothing is
   * held.
   */
  it('holds what it can read and names what it could not', async () => {
    const PROJECT = newProject()
    const issues = [
      issue({ number: 121, labels: ['feature'] }),
      issue({ number: 122, labels: ['feature'], dependencies: null }),
      issue({ number: 123, labels: ['bug'], dependencies: { blockedBy: 1, totalBlockedBy: 2 } }),
    ]

    const result = await runnableNow({ selection: SOLO, client: fakeClient(issues, PROJECT), queue })

    expect(result.runnable.map((r) => r.ref)).toEqual(['121', '122'])
    expect(result.skipped).toEqual([
      {
        ref: 123,
        reason: 'blocked-by',
        label: null,
        title: 'issue 123',
        kind: 'bug',
        blockedBy: 1,
        parent: null,
        subIssues: null,
      },
    ])
    expect(result.dependenciesUnread).toBe('GitHub sent no dependency summary for #122 — it is not held by a blocker')
  })

  /**
   * The colour is the repository's and is read, never invented (#85). Kinds are
   * unbounded since #76, so a colour Lingtai generated would have to be hashed
   * from the name — and a hash lands on the palette's reserved amber sooner or
   * later, silently. It comes off the issues this call already read, so asking
   * for it costs no request.
   */
  it('reports what colour the repository gives each kind it offers', async () => {
    const PROJECT = newProject()
    const issues = [
      issue({ number: 401, labels: [{ name: 'bug', color: '#d73a4a' }] }),
      issue({ number: 402, labels: [{ name: 'feature', color: '#a2eeef' }] }),
    ]

    const result = await runnableNow({ selection: SOLO, client: fakeClient(issues, PROJECT), queue })

    expect(result.kindColors).toEqual({ bug: '#d73a4a', feature: '#a2eeef' })
  })

  /**
   * A kind's colour is a fact about the repository, not about whether this
   * particular ticket can be run — and a held ticket is often the only open
   * issue a kind has. Learning colours only from runnable issues would lose a
   * kind's colour the moment its last queued item was claimed.
   */
  it("learns a kind's colour from an issue it is passing over", async () => {
    const PROJECT = newProject()
    const issues = [issue({ number: 403, labels: [{ name: 'bug', color: '#d73a4a' }, 'blocked'] })]

    const result = await runnableNow({ selection: SOLO, client: fakeClient(issues, PROJECT), queue })

    expect(result.runnable).toEqual([])
    expect(result.skipped).toEqual([
      {
        ref: 403,
        reason: 'excluded-label',
        label: 'blocked',
        title: 'issue 403',
        kind: 'bug',
        blockedBy: 0,
        parent: null,
        subIssues: null,
      },
    ])
    expect(result.kindColors).toEqual({ bug: '#d73a4a' })
  })

  /**
   * Absent, not defaulted. No colour is exactly what a renderer needs to hear
   * to render none — the kind stays grey text, which is what every kind was
   * before this existed.
   */
  it('says nothing about a label GitHub gives no colour for', async () => {
    const PROJECT = newProject()
    const issues = [issue({ number: 404, labels: ['bug'] })]

    const result = await runnableNow({ selection: SOLO, client: fakeClient(issues, PROJECT), queue })

    expect(result.kindColors).toEqual({})
  })

  it('appends nothing at all', async () => {
    const PROJECT = newProject()
    const issues = [issue({ number: 201, labels: ['bug'] })]

    await runnableNow({ selection: SOLO, client: fakeClient(issues, PROJECT), queue })

    // The whole point of 0012: which issues exist is GitHub's state, and one
    // event per issue per pass was reproducing a fact GitHub answers on demand.
    expect(await store.read(ticketStream(PROJECT, 201))).toEqual([])
  })

  /**
   * `only` means "look at these", not "these are all there is". It used to
   * matter because a partial answer written into the queue cache would delete
   * every task the caller did not name; now it only narrows the question.
   */
  it('asks about only the issues it was given', async () => {
    const PROJECT = newProject()
    const issues = [issue({ number: 301, labels: ['bug'] }), issue({ number: 302, labels: ['bug'] })]

    const result = await runnableNow({ selection: SOLO, client: fakeClient(issues, PROJECT), queue, only: [302] })

    expect(result.runnable.map((r) => r.ref)).toEqual(['302'])
  })

  /**
   * The whole of `#347` in one test. `RunnableNowOptions.client` is a port
   * discovery declares for itself — two functions — and `GitHubClient`
   * satisfies it structurally rather than the other way round. A plain object
   * with no cast and no network proves the port is the real requirement: a
   * second ticket source only ever has to implement this much.
   *
   * One listing carries `dependencies: null`, so the same run also exercises
   * `dependenciesUnread` through the narrower port, not just through
   * `GitHubClient`.
   */
  it('is satisfied by a plain object of two functions, not just by GitHubClient', async () => {
    const PROJECT = newProject()
    const issues = [
      issue({ number: 501, labels: ['bug'], title: 'a plain port' }),
      issue({ number: 502, labels: ['feature'], dependencies: null }),
      issue({ number: 503, labels: ['bug', 'agent:wip'] }),
    ]

    const plain: TicketSource = {
      listOpenIssues: async () => issues,
      getIssue: async (n) => {
        const found = issues.find((i) => i.number === n)
        if (!found) throw new Error(`no issue ${n}`)
        return { ...found, body: '' }
      },
    }

    const viaPort = await runnableNow({ selection: SOLO, client: plain, queue })
    const viaGitHubClient = await runnableNow({ selection: SOLO, client: fakeClient(issues, PROJECT), queue })

    expect(viaPort).toEqual(viaGitHubClient)
  })
})

describe('team mode and the landed label (#1310)', () => {
  const TEAM = { mode: 'team', tickets: 'github' } as const
  const DB = { mode: 'team', tickets: 'db' } as const
  const queue = { kinds: ['bug'], exclude: [], backoff: '1h', assignee: { login: 'me', take: 'all' as const } }
  const skip = (
    over: Omit<Partial<Issue>, 'labels'> & { labels?: string[] },
    selection: Parameters<typeof considerIssue>[2],
  ) => considerIssue(issue({ number: 1, labels: ['bug'], ...over }), queue, selection).skip

  it('takes only the issues assigned to the login, whatever the parsed take says', () => {
    expect(skip({ assignees: ['ME'] }, TEAM)).toBeNull()
    expect(skip({ assignees: ['you'] }, TEAM)).toBe('assigned-elsewhere')
    expect(skip({ assignees: [] }, TEAM)).toBe('unassigned')
    expect(skip({ assignees: ['you'] }, SOLO)).toBeNull()
  })

  it('takes every local ticket, whose listing carries no assignee', () => {
    expect(skip({ assignees: [] }, DB)).toBeNull()
    expect(skip({ assignees: [] }, { mode: 'solo', tickets: 'db' })).toBeNull()
  })

  it('passes over lingtai:landed in solo mode only, even with nothing excluded', () => {
    expect(skip({ labels: ['bug', 'Lingtai:Landed'] }, SOLO)).toBe('landed-elsewhere')
    expect(skip({ labels: ['bug', 'lingtai:landed'], assignees: ['me'] }, TEAM)).toBeNull()
  })

  it('ranks lingtai:pr-fix first in team mode, once, and makes it a kind of its own', () => {
    expect(rankedKinds(['bug', 'feature'], 'team')).toEqual(['lingtai:pr-fix', 'bug', 'feature'])
    expect(rankedKinds(['bug', 'Lingtai:PR-Fix'], 'team')).toEqual(['lingtai:pr-fix', 'bug'])
    expect(rankedKinds([], 'team')).toEqual(['lingtai:pr-fix'])
    expect(rankedKinds(['bug'], 'solo')).toEqual(['bug'])
    const mine = { assignees: ['me'] }
    expect(skip({ labels: ['lingtai:pr-fix'], ...mine }, TEAM)).toBeNull()
    expect(
      considerIssue(issue({ number: 1, labels: ['lingtai:pr-fix'], ...mine }), { ...queue, kinds: [] }, TEAM).skip,
    ).toBeNull()
  })

  it('passes over lingtai:pr-fix in solo mode, even with bug on it and nothing excluded', () => {
    expect(skip({ labels: ['bug', 'Lingtai:PR-Fix'] }, SOLO)).toBe('pr-fix-elsewhere')
    expect(skip({ labels: ['lingtai:pr-fix'] }, SOLO)).toBe('pr-fix-elsewhere')
  })
})

describe('runnableNow in a team project: a blocker that landed on branch.personal (#1423)', () => {
  const TEAM = { mode: 'team', tickets: 'github' } as const
  const teamQueue: QueueSettings = { ...queue, assignee: { take: 'mine', login: 'steven-zhc' } }
  const PROJECT = 'lingtai'
  const REPO = 'steven-zhc/lingtai'
  const sha = 'a'.repeat(40)

  /** #1396, blocked by one open blocker as GitHub's summary says, and assigned to this machine. */
  const dependent = (over: Partial<Issue> = {}) =>
    issue({
      number: 1396,
      labels: ['feature'],
      assignees: ['steven-zhc'],
      dependencies: { blockedBy: 1, totalBlockedBy: 1 },
      ...over,
    })

  const blocker = (over: Partial<BlockerRead> = {}): BlockerRead => ({
    repository: REPO,
    number: 1395,
    title: 'the blocker',
    state: 'open',
    ...over,
  })

  /** A counting fake for the per-issue read: what it answers, and how often it was asked. */
  const links = (answer: readonly BlockerRead[] | Error) => {
    const asked: number[] = []
    return {
      asked,
      links: {
        repository: REPO,
        listBlockedBy: async (n: number) => {
          asked.push(n)
          if (answer instanceof Error) throw answer
          return answer
        },
      },
    }
  }

  /** PR 1 with `ticket` in its draft, carried as far as `through` says. */
  const prWith = async (store: EventStore, ticket: string, through: 'draft' | 'in-progress' | 'merged' | 'closed') => {
    const stream = prStream(PROJECT, 1)
    const append = async (events: Parameters<EventStore['append']>[2]) => {
      await store.append(stream, await store.head(stream), events)
      await recordPrNumber(store, PROJECT, 1)
    }
    await append([{ type: 'PrDraftTicketAdded', actor: 'conductor', data: { ticket, mergeCommit: 'm', from: null } }])
    if (through === 'draft') return
    await append([{ type: 'PrSubmitRequested', actor: 'human:steven', data: { by: 'human:steven' } }])
    await append([
      {
        type: 'PrInProgress',
        actor: 'conductor',
        data: {
          because: 'submit',
          branch: 'team',
          main: 'main',
          frozenSha: sha,
          prBranch: 'team-pr-1',
          tickets: [{ ticket, mergeCommit: 'm', title: 't' }],
        },
      },
    ])
    if (through === 'merged') {
      await append([{ type: 'PrMerged', actor: 'conductor', data: { how: 'host', headSha: sha, mergeSha: sha } }])
    }
    if (through === 'closed') await append([{ type: 'PrClosed', actor: 'conductor', data: { headSha: sha } }])
  }

  const ask = async (
    store: EventStore,
    read: ReturnType<typeof links>,
    issues: Issue[] = [dependent()],
    selection: typeof TEAM | typeof SOLO = TEAM,
  ) =>
    runnableNow({
      selection,
      client: fakeClient(issues, PROJECT),
      queue: teamQueue,
      ...(selection.mode === 'team'
        ? { landed: { links: read.links, store, project: PROJECT, branch: 'steven-zhc/studio' } }
        : {}),
    })

  it('a blocker in the draft is landed: the dependent is offered and the offer names the blocker', async () => {
    const store = createMemoryEventStore()
    await prWith(store, '1395', 'draft')
    const read = links([blocker()])
    const found = await ask(store, read)
    expect(found.runnable.map((r) => r.ref)).toEqual(['1396'])
    expect(found.runnable[0]?.landedBlockers).toEqual([1395])
    expect(found.skipped).toEqual([])
    expect(read.asked).toEqual([1396])
    expect(blockersLanded([1395], 'steven-zhc/studio')).toBe('its blockers #1395 landed on steven-zhc/studio')
  })

  it('a blocker in no draft and no PR holds: passed over as blocked-by', async () => {
    const found = await ask(createMemoryEventStore(), links([blocker()]))
    expect(found.runnable).toEqual([])
    expect(found.skipped.map((s) => [s.ref, s.reason, s.held])).toEqual([[1396, 'blocked-by', undefined]])
  })

  it('a blocker list that cannot be read holds the dependent and says why', async () => {
    const found = await ask(createMemoryEventStore(), links(new Error('rate limited')))
    expect(found.runnable).toEqual([])
    expect(found.skipped[0]).toMatchObject({ reason: 'blocked-by', held: blockersUnread('rate limited') })
    expect(found.skipped[0]?.held).toBe('could not read its blockers: rate limited')
  })

  it("a blocker in another repository holds even when its number is in this project's draft", async () => {
    const store = createMemoryEventStore()
    await prWith(store, '1395', 'draft')
    const found = await ask(store, links([blocker({ repository: 'someone/else' })]))
    expect(found.skipped.map((s) => s.reason)).toEqual(['blocked-by'])
  })

  it('a blocker in a merged PR does not hold; one in a closed, unmerged PR does', async () => {
    const merged = createMemoryEventStore()
    await prWith(merged, '1395', 'merged')
    expect((await ask(merged, links([blocker()]))).runnable.map((r) => r.ref)).toEqual(['1396'])

    const inFlight = createMemoryEventStore()
    await prWith(inFlight, '1395', 'in-progress')
    expect((await ask(inFlight, links([blocker()]))).runnable.map((r) => r.ref)).toEqual(['1396'])

    const closed = createMemoryEventStore()
    await prWith(closed, '1395', 'closed')
    expect((await ask(closed, links([blocker()]))).skipped.map((s) => s.reason)).toEqual(['blocked-by'])
  })

  it('a full page of blockers holds the dependent and says so, though every one is closed', async () => {
    const many = Array.from({ length: 100 }, (_, i) => blocker({ number: 2000 + i, state: 'closed' }))
    const found = await ask(createMemoryEventStore(), links(many))
    expect(found.runnable).toEqual([])
    expect(found.skipped[0]).toMatchObject({ reason: 'blocked-by' })
    expect(found.skipped[0]?.held).toContain('100 blockers or more')
    expect(found.skipped[0]?.blockersRead).toMatchObject({ ok: false })
  })

  it('every blocker has to be closed or landed: one still open and unlanded holds', async () => {
    const store = createMemoryEventStore()
    await prWith(store, '1395', 'draft')
    const read = links([blocker(), blocker({ number: 1394 }), blocker({ number: 1300, state: 'closed' })])
    expect((await ask(store, read)).skipped.map((s) => s.reason)).toEqual(['blocked-by'])
  })

  it('asks nothing in solo mode, nor of an issue GitHub counts no open blocker for, nor of one another rule refuses', async () => {
    const solo = links([blocker()])
    expect((await ask(createMemoryEventStore(), solo, [dependent()], SOLO)).skipped.map((s) => s.reason)).toEqual([
      'blocked-by',
    ])
    expect(solo.asked).toEqual([])

    const clear = links([blocker()])
    const found = await ask(createMemoryEventStore(), clear, [
      dependent({ dependencies: { blockedBy: 0, totalBlockedBy: 1 } }),
      dependent({ number: 1397, assignees: ['somebody-else'] }),
    ])
    expect(found.runnable.map((r) => r.ref)).toEqual(['1396'])
    expect(found.skipped.map((s) => [s.ref, s.reason])).toEqual([[1397, 'blocked-by']])
    expect(clear.asked).toEqual([])
  })

  /** A store that records the stream of every `read` made on it, so the drafted read shows as a number. */
  const counted = (store: EventStore) => {
    const reads: unknown[] = []
    const proxy = new Proxy(store, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver)
        return key === 'read' && typeof value === 'function'
          ? (...args: unknown[]) => {
              reads.push(args[0])
              return (value as (...a: unknown[]) => unknown).apply(target, args)
            }
          : value
      },
    })
    return {
      reads,
      ofPr: (n: number) => reads.filter((r) => r === prStream(PROJECT, n)).length,
      store: proxy as EventStore,
    }
  }

  /** `listBlockedBy` answers per number; each answer is a function so a test may hold it open. */
  const scripted = (answer: (n: number) => Promise<readonly BlockerRead[]>) => {
    const asked: number[] = []
    let inFlight = 0
    let max = 0
    return {
      asked,
      max: () => max,
      links: {
        repository: REPO,
        listBlockedBy: async (n: number) => {
          asked.push(n)
          inFlight++
          max = Math.max(max, inFlight)
          try {
            return await answer(n)
          } finally {
            inFlight--
          }
        },
      },
    }
  }

  it('reads the blockers of held tickets eight at a time, never more, and all of them', async () => {
    let release!: () => void
    const latch = new Promise<void>((resolve) => (release = resolve))
    const read = scripted(async () => {
      await latch
      return [blocker({ state: 'closed' })]
    })
    const held = Array.from({ length: 20 }, (_, i) => dependent({ number: 1500 + i }))
    const pending = ask(createMemoryEventStore(), read as never, held)
    // Let every slot fill; the ninth read must not have started while the first eight are held open.
    for (let i = 0; i < 50 && read.asked.length < 8; i++) await new Promise((r) => setTimeout(r, 1))
    await new Promise((r) => setTimeout(r, 20))
    expect(read.asked).toHaveLength(8)
    release()
    const found = await pending
    expect(read.max()).toBe(8)
    expect([...read.asked].sort()).toEqual(held.map((h) => h.number).sort())
    expect(found.runnable.map((r) => r.ref)).toEqual(held.map((h) => String(h.number)))
  })

  it('concurrent reads give what the serial loop gave: every field, in listing order', async () => {
    const store = createMemoryEventStore()
    await prWith(store, '1395', 'draft')
    const answers: Record<number, readonly BlockerRead[] | Error> = {
      1601: new Error('rate limited'),
      1602: Array.from({ length: 100 }, (_, i) => blocker({ number: 2000 + i, state: 'closed' })),
      1603: [],
      1604: [blocker()],
      1607: [blocker({ number: 1300, state: 'closed' })],
    }
    const read = scripted(async (n) => {
      // Later tickets answer first, so completion order is the reverse of listing order.
      await new Promise((r) => setTimeout(r, (1608 - n) * 3))
      const a = answers[n]!
      if (a instanceof Error) throw a
      return a
    })
    const parent = { repository: REPO, number: 1500 }
    const subIssues = { total: 2, completed: 2 }
    const feature = (color: string) => [{ name: 'feature', color }]
    const issues = [
      dependent({ number: 1601, title: 'first', labels: feature('111111'), parent, subIssues }),
      dependent({ number: 1602, title: 'second', labels: feature('222222'), parent }),
      dependent({ number: 1603, title: 'third', subIssues }),
      dependent({ number: 1604, title: 'fourth', parent, subIssues }),
      dependent({ number: 1605, title: 'fifth', assignees: ['somebody-else'] }),
      dependent({ number: 1606, title: 'sixth', dependencies: null }),
      dependent({ number: 1607, title: 'seventh' }),
    ]
    const found = await ask(store, read as never, issues)
    expect(read.asked.slice().sort()).toEqual([1601, 1602, 1603, 1604, 1607])
    const skipped = (ref: number, title: string, why: string, over: object = {}) => ({
      ref,
      reason: 'blocked-by',
      label: null,
      title,
      kind: 'feature',
      blockedBy: 1,
      parent: null,
      subIssues: null,
      held: blockersUnread(why),
      blockersRead: { ok: false, problem: why },
      ...over,
    })
    const full = 'it has 100 blockers or more, which is more than one page reads'
    const none = 'GitHub listed none, though it counts some open'
    expect(found).toEqual({
      runnable: [
        { ref: '1604', title: 'fourth', kind: 'feature', parent, subIssues, landedBlockers: [1395] },
        { ref: '1606', title: 'sixth', kind: 'feature', parent: null, subIssues: null },
        { ref: '1607', title: 'seventh', kind: 'feature', parent: null, subIssues: null },
      ],
      skipped: [
        skipped(1601, 'first', 'rate limited', { parent, subIssues }),
        skipped(1602, 'second', full, { parent }),
        skipped(1603, 'third', none, { subIssues }),
        {
          ref: 1605,
          reason: 'blocked-by',
          label: null,
          title: 'fifth',
          kind: 'feature',
          blockedBy: 1,
          parent: null,
          subIssues: null,
        },
      ],
      // First wins, in listing order, though 1602 answered before 1601.
      kindColors: { feature: '111111' },
      dependenciesUnread: 'GitHub sent no dependency summary for #1606 — it is not held by a blocker',
      listed: expect.any(Array),
    })
  })

  it('the same number listed twice is two entries: each keeps its own read', async () => {
    let call = 0
    const read = scripted(async () => {
      // The first read to start fails; the second finds a closed blocker.
      if (call++ === 0) throw new Error('rate limited')
      return [blocker({ state: 'closed' })]
    })
    const found = await runnableNow({
      selection: TEAM,
      client: fakeClient([dependent()], PROJECT),
      queue: teamQueue,
      only: [1396, 1396],
      landed: {
        links: read.links as never,
        store: createMemoryEventStore(),
        project: PROJECT,
        branch: 'steven-zhc/studio',
      },
    })
    expect(read.asked).toEqual([1396, 1396])
    expect(found.skipped.map((s) => [s.ref, s.held, s.blockersRead])).toEqual([
      [1396, blockersUnread('rate limited'), { ok: false, problem: 'rate limited' }],
    ])
    expect(found.runnable.map((r) => r.ref)).toEqual(['1396'])
  })

  it('reads the drafted tickets never when no read needs them, and exactly once when several do', async () => {
    const seeded = async () => {
      const c = counted(createMemoryEventStore())
      await prWith(c.store, '1395', 'draft')
      return c
    }
    const page = Array.from({ length: 100 }, (_, i) => blocker({ number: 3000 + i }))
    const held = [dependent({ number: 1701 }), dependent({ number: 1702 })]

    // A full page, an empty list and a failure each hold without the drafted read.
    for (const answer of [page, [], new Error('rate limited')]) {
      const none = await seeded()
      const before = none.reads.length
      await ask(none.store, links(answer), held)
      expect(none.reads.length - before).toBe(0)
    }

    const one = await seeded()
    await ask(one.store, links([blocker()]), [dependent({ number: 1701 })])
    expect(one.ofPr(1)).toBe(1)

    const several = await seeded()
    const found = await ask(several.store, links([blocker()]), [
      dependent({ number: 1701 }),
      dependent({ number: 1702 }),
      dependent({ number: 1703 }),
    ])
    expect(found.runnable.map((r) => r.ref)).toEqual(['1701', '1702', '1703'])
    expect(several.ofPr(1)).toBe(1)
  })
})
