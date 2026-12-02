/**
 * A PR's three branches (#1373): `prBranches` per mock frame (`doc/milestone/0.16.0/team-mode/pr-branches.html`), built by
 * folding hand-written events with `reducePr`. Tests match nodes and edges, never pixel positions; `layoutBranches` is
 * held to properties — the 45° rule, the order along a lane, the width.
 */
import { type Envelope, reducePr } from '@lingtai/domain'
import type { Recipe } from '@lingtai/recipe'
import { Effect } from 'effect'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { PrDetail } from '../src/app/pr-detail.tsx'
import {
  type BranchModel,
  type Drawing,
  laneName,
  layoutBranches,
  prBranches,
  shownLabel,
} from '../src/lib/pr-branches.ts'
import { previousOf, prPage } from '../src/lib/pr-page.ts'

const STEPS = ['sync', 'build', 'summary', 'push', 'open', 'ci', 'topup', 'ready']
const OPTS = { main: 'main', personal: 'studio', stepNames: STEPS }

type Spec = readonly [string, unknown]
function events(specs: readonly Spec[]): Envelope[] {
  return specs.map(([type, data], i) => ({
    seq: BigInt(i + 1),
    streamId: 'pr-p-2',
    version: i + 1,
    type,
    schemaVer: 1,
    data,
    actor: 'conductor',
    causation: null,
    at: new Date(Date.UTC(2026, 10, 23, 10, 0, i)),
  }))
}
const model = (specs: readonly Spec[]): BranchModel => {
  const evs = events(specs)
  const m = prBranches(reducePr(evs), evs, [], OPTS)
  if (m === null) throw new Error('no drawing')
  return m
}
/** The lane's drawn nodes as `kind:line | line`, in order: a dot is a commit and its lines are what happened at it. */
const on = (m: BranchModel, lane: string) =>
  m.nodes.filter((n) => n.lane === lane && !n.hidden).map((n) => `${n.kind}:${n.lines.map((l) => l.text).join(' | ')}`)
const lines = (m: BranchModel) =>
  m.edges.map((e) => {
    const f = m.nodes.find((n) => n.id === e.from)!
    const t = m.nodes.find((n) => n.id === e.to)!
    return `${e.kind}/${e.state} ${f.lane}→${t.lane}`
  })

const tickets = [
  { ticket: '1364', mergeCommit: 'aa', title: 'a' },
  { ticket: '1368', mergeCommit: 'bb', title: 'b' },
]
const started = (because = 'submit'): Spec => [
  'PrInProgress',
  { because, branch: 'studio', main: 'main', frozenSha: '6266142aaaa', prBranch: 'studio-pr-2', tickets },
]
const bs = (how: string, mainCommit: string, head: string): Spec => ['BranchSynced', { mainCommit, head, how }]
/** A sync as the conductor writes it: a clean one is the step's record, then the build's; the others are one event. */
const sync = (how = 'clean', mainCommit = '856398cdddd', head = '0ab635bffff'): Spec[] =>
  how === 'clean'
    ? [['PrStepDone', { step: 'sync', headSha: head }], bs(how, mainCommit, head)]
    : [bs(how, mainCommit, head)]
const step = (s: string, headSha = '0ab635bffff'): Spec => ['PrStepDone', { step: s, headSha }]
const pushed = (headSha = '0ab635bffff'): Spec => ['PrPushed', { headSha, found: 'pushed' }]
const draftOpened: Spec = ['PrDraftOpened', { number: 1370, nodeId: 'N', url: 'https://x/pull/1370', found: 'opened' }]
const green: Spec = [
  'PrChecked',
  { headSha: '0ab635bffff', verdict: 'green', checks: [{ name: 'check', state: 'success', url: '' }] },
]
const opened: Spec = ['PrOpened', { host: 'github', number: 1370, url: 'https://x/pull/1370' }]
const inReview: Spec[] = [started(), ...sync(), step('build'), step('summary'), pushed(), draftOpened, green, opened]
const mergedBack = (prHead = '0ab635bffff', mergeCommit = 'ef8a4d6eeee'): Spec => [
  'PrMergedBack',
  { prHead, mergeCommit, how: 'clean' },
]
const waits = (reason: string, stepName: string): Spec => [
  'PrWaiting',
  { step: stepName, reason, detail: `because ${reason}`, headSha: '0ab635bffff' },
]

describe('the mock frames, as events', () => {
  it('01 draft: tickets on your branch, Submit still to come, no PR yet', () => {
    const m = prBranches(
      null,
      [],
      [
        { ticket: '1364', title: 'a', mergeCommit: 'aa' },
        { ticket: '1368', title: 'b', mergeCommit: 'bb' },
      ],
      OPTS,
    )!
    expect(on(m, 'personal')).toEqual(['ticket:#1364', 'ticket:#1368', 'todo:Submit freezes here'])
    expect(on(m, 'pr')).toEqual([])
    expect(m.edges).toEqual([])
    expect(m.lanes.pr).toBeNull()
    expect(m.words).toContain('no PR yet')
    expect(m.brace?.text).toBe('2 tickets in Draft PR')
  })

  it('01 draft whose tickets cannot be read draws nothing', () => {
    expect(prBranches(null, [], { error: 'no db' }, OPTS)).toBeNull()
  })

  it('02 in progress: freeze, fork, sync from main, CI running, ready to come', () => {
    const m = model([started(), ...sync(), step('build'), step('summary'), pushed(), draftOpened])
    expect(on(m, 'personal')).toEqual(['ticket:#1364', 'ticket:#1368', 'done:6266142 frozen'])
    expect(on(m, 'main')).toEqual(['main:856398c'])
    expect(on(m, 'pr')).toEqual(['done:0ab635b sync | build ✓ | pushed · #1370', 'running:CI …', 'todo:ready'])
    expect(lines(m)).toEqual(['fork/done personal→pr', 'sync/done main→pr'])
    expect(m.nodes.find((n) => n.id === m.now)?.label).toBe('CI …')
  })

  it('03 waiting on a sync conflict: a red node and a red line from main', () => {
    const m = model([started(), waits('sync-conflict', 'sync')])
    expect(on(m, 'pr')).toEqual(['waiting:conflicts with main', 'todo:ready'])
    expect(lines(m)).toEqual(['fork/done personal→pr', 'sync/red main→pr'])
    expect(m.nodes.find((n) => n.id === m.now)?.kind).toBe('waiting')
  })

  it('04 CI red: pushed, then a red CI node', () => {
    const m = model([
      started(),
      ...sync(),
      step('build'),
      step('summary'),
      pushed(),
      draftOpened,
      waits('ci-red', 'ci'),
    ])
    expect(on(m, 'pr')).toEqual(['waiting:0ab635b sync | build ✓ | pushed · #1370 | CI failed', 'todo:ready'])
    expect(lines(m)).toEqual(['fork/done personal→pr', 'sync/done main→pr'])
  })

  it('05 a pr-fix lands: a second walk on the same lane, syncing a newer main, nothing forked twice', () => {
    const m = model([
      ...inReview,
      mergedBack(),
      ['PrFixLanded', { ticket: '1371', mergeCommit: 'fx1', title: 'fix' }],
      started('pr-fix'),
      ...sync('clean', 'e4c4ae6cccc', '9999999ffff'),
    ])
    expect(on(m, 'main')).toEqual(['main:856398c', 'main:e4c4ae6'])
    expect(on(m, 'pr')).toEqual([
      'done:0ab635b sync',
      'done:ready',
      'ticket:#1371 pr-fix',
      'done:9999999 sync | build ✓',
      'running:summary …',
      'todo:ready',
    ])
    expect(lines(m).filter((l) => l.startsWith('fork'))).toHaveLength(1)
    expect(lines(m).filter((l) => l.startsWith('sync'))).toHaveLength(2)
  })

  it('06 back in review: merged back a second time, one back line per walk', () => {
    const m = model([
      ...inReview,
      mergedBack(),
      ['PrFixLanded', { ticket: '1371', mergeCommit: 'fx1', title: 'fix' }],
      started('pr-fix'),
      ...sync('clean', 'e4c4ae6cccc', '9999999ffff'),
      step('build', '9999999ffff'),
      pushed('9999999ffff'),
      green,
      opened,
      mergedBack('9999999ffff', 'bbbbbbb1111'),
    ])
    expect(on(m, 'personal').filter((l) => l.includes('merged back'))).toEqual([
      'done:ef8a4d6 merged back',
      'done:bbbbbbb merged back',
    ])
    expect(lines(m).filter((l) => l.startsWith('back'))).toEqual(['back/done pr→personal', 'back/done pr→personal'])
  })

  it('07 an outside commit is a node of its own, then the walk goes on', () => {
    const m = model([
      started(),
      ...sync(),
      step('summary'),
      pushed(),
      [
        'PrOutsideMerged',
        {
          remoteHead: 'a1b2c3dxxxx',
          commits: [{ sha: 'a1b2c3dxxxx', author: 'alice', subject: 's' }],
          omitted: 0,
          head: 'h1',
          how: 'clean',
        },
      ],
    ])
    expect(on(m, 'pr')).toEqual([
      'done:0ab635b sync | build ✓ | pushed',
      'outside:a1b2c3d · alice',
      'running:open …',
      'todo:ready',
    ])
  })

  it('08 in review, merged back: back line done, the merge into main still to come', () => {
    const m = model([...inReview, mergedBack()])
    expect(on(m, 'personal').at(-1)).toBe('done:ef8a4d6 merged back')
    expect(on(m, 'pr').at(-1)).toBe('done:0ab635b sync | build ✓ | pushed · #1370 | CI ✓ · ready')
    expect(on(m, 'main')).toEqual(['main:856398c', 'todo:you merge #1370'])
    expect(lines(m)).toEqual([
      'fork/done personal→pr',
      'sync/done main→pr',
      'back/done pr→personal',
      'merge/todo pr→main',
    ])
  })

  it('09 nothing to merge back: said in words, no line drawn', () => {
    const m = model([
      started(),
      ...sync('already', '590940cdddd', '6266142aaaa'),
      ['PrStepDone', { step: 'build', headSha: '6266142aaaa' }],
      pushed('6266142aaaa'),
      draftOpened,
      [
        'PrChecked',
        { headSha: '6266142aaaa', verdict: 'green', checks: [{ name: 'check', state: 'success', url: '' }] },
      ],
      opened,
    ])
    expect(m.words).toContain('nothing to merge back')
    expect(lines(m).some((l) => l.startsWith('back'))).toBe(false)
    expect(on(m, 'main')[0]).toBe('main:590940c — already in your branch')
    expect(lines(m)).not.toContain('sync/done main→pr')
  })

  it('a merge back still owed is a hollow line, never a done one', () => {
    const m = model([...inReview])
    expect(lines(m)).toContain('back/todo pr→personal')
    expect(lines(m)).not.toContain('back/done pr→personal')
  })

  it('10 the merge back conflicts: a red node and a red line', () => {
    const m = model([...inReview, ['PrMergeBackFailed', { prHead: '0ab635bffff', why: 'conflict', detail: 'x' }]])
    expect(on(m, 'personal').at(-1)).toBe('waiting:merge back: conflicts')
    expect(lines(m)).toContain('back/red pr→personal')
    expect(lines(m)).not.toContain('back/todo pr→personal')
    expect(lines(m)).toContain('merge/todo pr→main')
  })

  it('11 main moved after the sync: the log names no such commit, so it draws as frame 08', () => {
    const eight = model([...inReview, mergedBack()])
    const eleven = model([...inReview, mergedBack()])
    expect(on(eleven, 'main')).toEqual(on(eight, 'main'))
    expect(on(eleven, 'main').join()).not.toContain('not in this PR')
  })

  it('12 merged: a merge node on main, then the catch-up with a line from main', () => {
    const m = model([
      ...inReview,
      mergedBack(),
      ['PrMerged', { how: 'host', headSha: '0ab635bffff', mergeSha: '1234567aaaa' }],
      ['PrCaughtUp', { mainSha: '7654321bbbb', mergeCommit: 'cu1cu1cu1' }],
    ])
    expect(on(m, 'main')).toEqual(['main:856398c', 'merged:1234567 merged', 'main:7654321'])
    expect(on(m, 'personal').at(-1)).toBe('done:caught up with main')
    expect(lines(m)).toEqual([
      'fork/done personal→pr',
      'sync/done main→pr',
      'back/done pr→personal',
      'merge/done pr→main',
      'catch-up/done main→personal',
    ])
  })

  it('12 merged by git: the merge has no sha; an already-caught-up personal branch is words', () => {
    const m = model([
      ...inReview,
      mergedBack(),
      ['PrMerged', { how: 'git', headSha: '0ab635bffff', mergeSha: null }],
      ['PrCaughtUp', { mainSha: '7654321bbbb', mergeCommit: null }],
    ])
    expect(m.nodes.find((n) => n.kind === 'merged')).toMatchObject({ label: 'merged', sha: null })
    expect(m.words).toContain('already caught up')
    expect(lines(m).some((l) => l.startsWith('catch-up'))).toBe(false)
  })

  it('12 a failed catch-up is red', () => {
    const m = model([
      ...inReview,
      mergedBack(),
      ['PrMerged', { how: 'host', headSha: '0ab635bffff', mergeSha: '1234567aaaa' }],
      ['PrCatchUpFailed', { mainSha: '7654321bbbb', why: 'conflict', detail: 'x' }],
    ])
    expect(lines(m)).toContain('catch-up/red main→personal')
  })

  describe('owed work is drawn as owed, waiting work as waiting', () => {
    const merged: Spec[] = [
      ...inReview,
      mergedBack(),
      ['PrMerged', { how: 'host', headSha: '0ab635bffff', mergeSha: '1234567aaaa' }],
    ]
    const nowOf = (m: BranchModel) => m.nodes.find((n) => n.id === m.now)!
    for (const why of ['locked', 'unknown'] as const) {
      it(`a ${why} catch-up is owed: ordinary, retried automatically, with its reason`, () => {
        const m = model([...merged, ['PrCatchUpFailed', { mainSha: '7654321bbbb', why, detail: `the ${why} reason` }]])
        const n = nowOf(m)
        expect(n.lines.map((l) => l.text)).toEqual([`catch-up owed, retried automatically, because the ${why} reason`])
        expect(n.lines.every((l) => l.tone === undefined)).toBe(true)
        expect(n.kind).not.toBe('waiting')
        expect(lines(m)).toContain('catch-up/todo main→personal')
      })
    }
    for (const why of ['conflict', 'red', 'environment'] as const) {
      it(`a ${why} catch-up waits on a person: red`, () => {
        const m = model([...merged, ['PrCatchUpFailed', { mainSha: '7654321bbbb', why, detail: 'x' }]])
        expect(nowOf(m).lines.some((l) => l.tone === 'red')).toBe(true)
        expect(nowOf(m).kind).toBe('waiting')
        expect(nowOf(m).lines[0]!.text).not.toContain('owed')
        expect(lines(m)).toContain('catch-up/red main→personal')
      })
    }
    it('a lost-push catch-up is red until released, then owed again', () => {
      const failed: Spec = ['PrCatchUpFailed', { mainSha: '7654321bbbb', why: 'lost-push', detail: 'x' }]
      const red = model([...merged, failed])
      expect(lines(red)).toContain('catch-up/red main→personal')
      expect(nowOf(red).kind).toBe('waiting')
      for (const release of [
        ['PrRetryRequested', { by: 'h' }],
        ['PrRoundsGranted', { by: 'h', merging: 'back', commit: '7654321bbbb', rounds: 3 }],
      ] as Spec[]) {
        const m = model([...merged, failed, release])
        expect(lines(m)).toContain('catch-up/todo main→personal')
        expect(nowOf(m).kind).not.toBe('waiting')
        expect(nowOf(m).lines.every((l) => l.tone === undefined)).toBe(true)
      }
    })
    it('successive merge-back failures on one head: the latest decides the connector', () => {
      const m = model([
        ...inReview,
        ['PrMergeBackFailed', { prHead: '0ab635bffff', why: 'unknown', detail: 'a' }],
        ['PrMergeBackFailed', { prHead: '0ab635bffff', why: 'environment', detail: 'b' }],
      ])
      expect(m.edges.filter((e) => e.kind === 'back').map((e) => e.state)).toEqual(['red'])
      expect(nowOf(m).kind).toBe('waiting')
    })
    it('an earlier locked catch-up stays ordinary once a later one caught up or failed otherwise', () => {
      const locked: Spec = ['PrCatchUpFailed', { mainSha: '7654321bbbb', why: 'locked', detail: 'the lock' }]
      const done = model([...merged, locked, ['PrCaughtUp', { mainSha: '7654321bbbb', mergeCommit: 'cu1cu1cu1' }]])
      expect(lines(done)).toContain('catch-up/todo main→personal')
      expect(lines(done)).not.toContain('catch-up/red main→personal')
      const then = model([
        ...merged,
        locked,
        ['PrCatchUpFailed', { mainSha: '7654321bbbb', why: 'conflict', detail: 'x' }],
      ])
      const states = then.edges.filter((e) => e.kind === 'catch-up').map((e) => e.state)
      expect(states).toEqual(['todo', 'red'])
    })
    for (const why of ['locked', 'unknown'] as const) {
      it(`a ${why} merge back is owed`, () => {
        const m = model([...inReview, ['PrMergeBackFailed', { prHead: '0ab635bffff', why, detail: 'because' }]])
        const n = nowOf(m)
        expect(n.lines.map((l) => l.text)).toEqual(['merge back owed, retried automatically, because because'])
        expect(n.lines.every((l) => l.tone === undefined)).toBe(true)
        expect(n.kind).not.toBe('waiting')
        expect(m.edges.filter((e) => e.kind === 'back').map((e) => e.state)).toEqual(['todo'])
      })
    }
    for (const why of ['conflict', 'red', 'lost-push'] as const) {
      it(`a ${why} merge back waits on a person: red`, () => {
        const m = model([...inReview, ['PrMergeBackFailed', { prHead: '0ab635bffff', why, detail: 'x' }]])
        expect(nowOf(m).lines.some((l) => l.tone === 'red')).toBe(true)
        expect(m.edges.filter((e) => e.kind === 'back').map((e) => e.state)).toEqual(['red'])
      })
    }
  })

  it('13 closed before review: the personal branch is untouched, the tickets are Draft again', () => {
    const m = model([
      started(),
      waits('sync-conflict', 'sync'),
      ['PrBackRequested', { by: 'human:steven' }],
      ['PrClosed', { headSha: '6266142aaaa' }],
    ])
    expect(on(m, 'pr')).toContain('todo:× closed by lingtai pr back')
    expect(on(m, 'pr')[0]).toBe('waiting:conflicts with main')
    expect(on(m, 'personal').at(-1)).toBe('todo:the tickets are Draft again')
    expect(m.lanes.gone).toBe(true)
    expect(lines(m).some((l) => l.startsWith('back'))).toBe(false)
  })

  it('14 closed after review: what was merged back stays', () => {
    const m = model([
      ...inReview,
      mergedBack(),
      ['PrBackRequested', { by: 'human:steven' }],
      ['PrClosed', { headSha: '0ab635bffff' }],
    ])
    expect(on(m, 'personal').at(-1)).toBe('done:ef8a4d6 merged back — stays')
    expect(on(m, 'personal')).not.toContain('todo:the tickets are Draft again')
    expect(on(m, 'pr').at(-1)).toBe(
      'done:0ab635b sync | build ✓ | pushed · #1370 | CI ✓ · ready | × closed by lingtai pr back',
    )
  })
})

describe('the edges of the builder', () => {
  it('a sync step done before its build has run has no main sha, and its line is hollow', () => {
    const m = model([started(), ['PrStepDone', { step: 'sync', headSha: 'cafecafe123', main: '856398cdddd' }]])
    expect(on(m, 'pr')[0]).toBe('done:cafecaf sync')
    expect(on(m, 'main')).toEqual(['main:856398c'])
    expect(lines(m)).toContain('sync/todo main→pr')
  })

  it('the sync that finishes later completes that node and line', () => {
    const m = model([started(), step('sync', 'cafecafe123'), ...sync('clean', '856398cdddd', 'cafecafe123')])
    expect(on(m, 'main')).toEqual(['main:856398c'])
    expect(lines(m)).toContain('sync/done main→pr')
  })

  it('past five tickets the brace carries +N; past three walks the gutter says how many earlier ones', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ ticket: `${100 + i}`, mergeCommit: 'c', title: 't' }))
    const walk = (n: number): Spec[] => [
      [
        'PrInProgress',
        {
          because: n === 0 ? 'submit' : 'retry',
          branch: 'studio',
          main: 'main',
          frozenSha: 'f0f0f0f',
          prBranch: 'studio-pr-2',
          tickets: many,
        },
      ],
      ...sync('clean', `${n}`.repeat(8), `${n}`.repeat(9)),
    ]
    const m = model([0, 1, 2, 3, 4].flatMap(walk))
    expect(m.brace?.text).toBe('in this PR: #100 #101 #102 #103 #104 +3')
    expect(m.words).toContain('earlier walks: 2')
    expect(m.nodes.filter((n) => n.lane === 'pr' && n.label.endsWith(' sync'))).toHaveLength(3)
  })

  it("a pr-fix landed after a merge back: the frozen commit is not the personal branch's, so a merge back is owed", () => {
    const fixSha = 'f1f1f1f1f1f1'
    const m = model([
      started(),
      ...sync('already', '590940cdddd', '6266142aaaa'),
      step('build', '6266142aaaa'),
      pushed('6266142aaaa'),
      draftOpened,
      ['PrChecked', { headSha: '6266142aaaa', verdict: 'green', checks: [{ name: 'c', state: 'success', url: '' }] }],
      opened,
      mergedBack('6266142aaaa'),
      ['PrFixLanded', { ticket: '1371', mergeCommit: fixSha, title: 'fix' }],
      started('pr-fix'),
      ...sync('already', '590940cdddd', fixSha),
      step('build', fixSha),
      pushed(fixSha),
      green,
      opened,
    ])
    expect(m.words).not.toContain('nothing to merge back')
    expect(lines(m)).toContain('back/todo pr→personal')
  })

  it('a pr-fix that finds the commit already in again leaves one already-in line on the main dot', () => {
    const m = model([
      started(),
      ...sync('already', '590940cdddd', '6266142aaaa'),
      pushed('6266142aaaa'),
      started('pr-fix'),
      ...sync('already', '590940cdddd', 'f1f1f1f1f1f1'),
      pushed('f1f1f1f1f1f1'),
    ])
    const mains = m.nodes.filter((n) => n.lane === 'main' && n.sha === '590940cdddd')
    expect(mains).toHaveLength(1)
    expect(mains[0]!.lines.map((l) => l.text)).toEqual(['590940c — already in your branch'])
    expect(mains[0]!.lines[0]!.walks).toEqual(expect.arrayContaining([1, 2]))
    expectNoCollisions(layoutBranches(m, 1000))
  })

  it('keeps the one already-in line when the cap drops the first walk', () => {
    const start = (n: number): Spec => [
      'PrInProgress',
      {
        because: n === 0 ? 'submit' : 'retry',
        branch: 'studio',
        main: 'main',
        frozenSha: 'f0f0f0f',
        prBranch: 'studio-pr-2',
        tickets: [{ ticket: '1', mergeCommit: 'a1a1a1a', title: 't' }],
      },
    ]
    const m = model([
      start(0),
      bs('already', 'dcce6cdaaaa', '1111111aaaa'),
      start(1),
      bs('already', 'dcce6cdaaaa', '2222222aaaa'),
      start(2),
      ...sync('clean', '3333333aaaa', '3333333bbbb'),
      start(3),
      ...sync('clean', '4444444aaaa', '4444444bbbb'),
    ])
    const mains = m.nodes.filter((n) => n.lane === 'main' && n.sha === 'dcce6cdaaaa')
    expect(mains).toHaveLength(1)
    expect(mains[0]!.lines).toHaveLength(1)
    expect(mains[0]!.lines[0]!.walks.some((w) => w > 1)).toBe(true)
  })

  it('names the first walk of the already-in lines when walk 1 is not among them', () => {
    const start = (n: number): Spec => [
      'PrInProgress',
      {
        because: n === 0 ? 'submit' : 'retry',
        branch: 'studio',
        main: 'main',
        frozenSha: 'f0f0f0f',
        prBranch: 'studio-pr-2',
        tickets: [{ ticket: '1', mergeCommit: 'a1a1a1a', title: 't' }],
      },
    ]
    const m = model([
      start(0),
      ...sync('clean', '2222222aaaa', '2222222bbbb'),
      start(1),
      bs('already', 'dcce6cdaaaa', '1111111aaaa'),
      start(2),
      bs('already', 'dcce6cdaaaa', '3333333aaaa'),
    ])
    const mains = m.nodes.filter((n) => n.lane === 'main' && n.sha === 'dcce6cdaaaa')
    expect(mains).toHaveLength(1)
    expect(mains[0]!.lines.map((l) => l.text)).toEqual(['dcce6cd — already in this PR'])
  })

  it('a failure that was recovered from is not where now stands', () => {
    const m = model([
      ...inReview,
      mergedBack(),
      ['PrMerged', { how: 'host', headSha: '0ab635bffff', mergeSha: '1234567aaaa' }],
      ['PrCatchUpFailed', { mainSha: '7654321bbbb', why: 'locked', detail: 'x' }],
      ['PrCaughtUp', { mainSha: '7654321bbbb', mergeCommit: 'cu1cu1cu1' }],
    ])
    expect(m.nodes.find((n) => n.id === m.now)?.kind).not.toBe('waiting')
    const b = model([
      ...inReview,
      ['PrMergeBackFailed', { prHead: '0ab635bffff', why: 'conflict', detail: 'x' }],
      mergedBack(),
    ])
    expect(b.nodes.find((n) => n.id === b.now)?.kind).not.toBe('waiting')
  })

  it('a catch-up that finds nothing to merge also clears the failure now stood at', () => {
    const m = model([
      ...inReview,
      mergedBack(),
      ['PrMerged', { how: 'host', headSha: '0ab635bffff', mergeSha: '1234567aaaa' }],
      ['PrCatchUpFailed', { mainSha: '7654321bbbb', why: 'locked', detail: 'x' }],
      ['PrCaughtUp', { mainSha: '7654321bbbb', mergeCommit: null }],
    ])
    expect(m.words).toContain('already caught up')
    expect(m.nodes.find((n) => n.id === m.now)?.label).not.toContain('catch-up')
    expect(m.nodes.find((n) => n.id === m.now)?.kind).not.toBe('waiting')
  })

  it('a PR with no events yet draws nothing but lanes', () => {
    const m = model([['PrSubmitRequested', { by: 'human:steven' }]])
    expect(m.nodes).toEqual([])
    expect(m.words).toEqual(['not started'])
  })
})

/** PR 1 as F17 shows it: a local PR merged by git, so the merge has no sha and the catch-up follows it. */
const pr1: Spec[] = [
  [
    'PrInProgress',
    {
      because: 'submit',
      branch: 'studio',
      main: 'main',
      frozenSha: 'b3b0964aaaa',
      prBranch: 'studio-pr-1',
      tickets: [
        { ticket: '1', mergeCommit: 'a1a1a1a', title: 'one' },
        { ticket: '5', mergeCommit: 'a5a5a5a', title: 'five' },
        { ticket: '4', mergeCommit: 'a4a4a4a', title: 'four' },
      ],
    },
  ],
  bs('clean', 'c7c0f78bbbb', 'fea9eb1cccc'),
  step('build', 'fea9eb1cccc'),
  pushed('fea9eb1cccc'),
  mergedBack('fea9eb1cccc', '43b7af4dddd'),
  ['PrMerged', { how: 'git', headSha: 'fea9eb1cccc', mergeSha: null }],
  ['PrCaughtUp', { mainSha: 'bae6df3eeee', mergeCommit: '34ffb95ffff' }],
]

type Seg = readonly [number, number, number, number]
/** Whether the segment passes through the rectangle's interior (Liang–Barsky clip). */
function crosses([x1, y1, x2, y2]: Seg, r: { x: number; y: number; width: number; height: number }): boolean {
  let t0 = 0
  let t1 = 1
  const dx = x2 - x1
  const dy = y2 - y1
  const edges: [number, number][] = [
    [-dx, x1 - r.x],
    [dx, r.x + r.width - x1],
    [-dy, y1 - r.y],
    [dy, r.y + r.height - y1],
  ]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q <= 0) return false
    } else {
      const t = q / p
      if (p < 0) t0 = Math.max(t0, t)
      else t1 = Math.min(t1, t)
    }
  }
  return t0 < t1 - 1e-9
}

/** The segments the page draws: each connector's run along its lane and then its 45°, and the three lane lines. */
function drawnLines(d: Drawing): Seg[] {
  const out: Seg[] = []
  for (const e of d.edges) {
    const bend = Math.max(e.x1, e.x2 - Math.abs(e.y2 - e.y1))
    out.push([e.x1, e.y1, bend, e.y1], [bend, e.y1, e.x2, e.y2])
  }
  out.push(
    [d.gutter, d.laneY.main, d.width - 15, d.laneY.main],
    [d.gutter, d.laneY.personal, d.width - 15, d.laneY.personal],
  )
  if (d.prSpan !== null) out.push([d.prSpan[0], d.laneY.pr, d.prSpan[1], d.laneY.pr])
  return out
}

/** What must hold of any drawing: no two marks overlap and *now* stands clear of all of them. */
function expectNoCollisions(d: Drawing) {
  const dots = d.nodes.filter((n) => !n.hidden)
  const R = (n: (typeof dots)[number]) => (n.kind === 'ticket' ? 4.5 : 7)
  for (const lane of ['main', 'pr', 'personal'] as const) {
    const xs = d.nodes.filter((n) => n.lane === lane).map((n) => n.x)
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(36 - 1e-6)
  }
  for (const a of dots) for (const b of dots) if (a !== b) expect([a.x, a.y]).not.toEqual([b.x, b.y])
  const boxes = d.nodes.flatMap((n) => (n.box === null ? [] : [{ n, ...n.box }]))
  for (const a of boxes)
    for (const b of boxes)
      if (a !== b)
        expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false)
  for (const b of boxes)
    for (const n of dots) expect(n.x >= b.x && n.x <= b.x + b.width && n.y >= b.y && n.y <= b.y + b.height).toBe(false)
  for (const s of drawnLines(d)) for (const b of boxes) expect(crosses(s, b), `${b.n.id} crosses ${s}`).toBe(false)
  expect(d.passes).toBeLessThan(400)
  if (d.nowX !== null) {
    for (const b of boxes) expect(d.nowX).toBeGreaterThan(b.x + b.width)
    for (const n of dots) expect(d.nowX).toBeGreaterThan(n.x + R(n))
    expect(d.nowX + 'now'.length * 6.2).toBeLessThanOrEqual(d.width)
  }
}

describe('PR 1 as F17 shows it', () => {
  const m = model(pr1)
  const d = layoutBranches(m, 1000)
  const lane = (l: string) => m.nodes.filter((n) => n.lane === l && !n.hidden)

  it('is one dot per commit and one green dot for the merge', () => {
    expect(on(m, 'main')).toEqual(['main:c7c0f78', 'merged:merged'])
    expect(m.nodes.find((n) => n.kind === 'merged')?.sha).toBeNull()
    expect(lane('pr').map((n) => n.sha)).toEqual(['fea9eb1cccc'])
    expect(on(m, 'pr')).toEqual(['done:fea9eb1 sync | build ✓ | pushed'])
    expect(on(m, 'personal')).toEqual([
      'ticket:#1',
      'ticket:#5',
      'ticket:#4',
      'done:b3b0964 frozen',
      'done:43b7af4 merged back',
      'done:caught up with main',
    ])
  })

  it('leaves the catch-up from the merge dot without writing its sha on it', () => {
    const merged = m.nodes.find((n) => n.kind === 'merged')!
    const up = m.edges.find((e) => e.kind === 'catch-up')!
    expect(up.from).toBe(merged.id)
    expect(merged.lines.map((l) => l.text).join()).not.toContain('bae6df3')
  })

  it('draws now, and nothing overlaps', () => {
    expect(d.nowX).not.toBeNull()
    expectNoCollisions(d)
  })

  it('draws a merge whose sha is known as one dot', () => {
    const k = model([...pr1.slice(0, 5), ['PrMerged', { how: 'host', headSha: 'x', mergeSha: 'bae6df3eeee' }], pr1[6]!])
    expect(on(k, 'main')).toEqual(['main:c7c0f78', 'merged:bae6df3 merged'])
  })

  it('keeps a host merge and a later main commit as two dots', () => {
    const k = model([...pr1.slice(0, 5), ['PrMerged', { how: 'host', headSha: 'x', mergeSha: '1234567aaaa' }], pr1[6]!])
    expect(on(k, 'main')).toEqual(['main:c7c0f78', 'merged:1234567 merged', 'main:bae6df3'])
  })
})

describe('PR 1 with a failed catch-up first, and walks that repeat themselves', () => {
  it('draws the failure and its retry as one merge dot, and nothing overlaps', () => {
    for (const sha of ['bae6df3eeee']) {
      const k = [
        ...pr1.slice(0, 5),
        ['PrMerged', { how: 'host', headSha: 'x', mergeSha: sha }] as Spec,
        ['PrCatchUpFailed', { mainSha: 'bae6df3eeee', why: 'conflict', detail: 'x' }] as Spec,
        pr1[6]!,
      ]
      const m = model(k)
      expect(on(m, 'main')).toEqual(['main:c7c0f78', 'merged:bae6df3 merged'])
      const up = m.edges.filter((e) => e.kind === 'catch-up')
      expect(up).toHaveLength(2)
      expect(new Set(up.map((e) => e.from)).size).toBe(1)
      const d = layoutBranches(m, 1000)
      expect(d.width).toBeLessThan(2000)
      expectNoCollisions(d)
      // Never steeper than 45°: the page runs the rest along the lane.
      for (const e of d.edges) expect(e.x2 - e.x1).toBeGreaterThanOrEqual(Math.abs(e.y2 - e.y1) - 1e-6)
    }
  })

  it('draws a main commit synced again into a later head as one main dot', () => {
    const m = model([
      started(),
      ...sync('clean', '856398cdddd', '0ab635bffff'),
      pushed(),
      ...sync('clean', '856398cdddd', '9999999aaaa'),
    ])
    expect(m.nodes.filter((n) => n.lane === 'main' && n.sha === '856398cdddd')).toHaveLength(1)
    expectNoCollisions(layoutBranches(m, 1000))
  })

  it('draws a main commit once, with its already-in-this-PR line alone', () => {
    const m = model([
      started(),
      ...sync('clean', 'dcce6cdaaaa', '0ab635bffff'),
      pushed(),
      bs('already', 'dcce6cdaaaa', '9999999aaaa'),
    ])
    const mains = m.nodes.filter((n) => n.lane === 'main' && n.sha === 'dcce6cdaaaa')
    expect(mains).toHaveLength(1)
    expect(mains[0]!.lines.map((l) => l.text)).toEqual(['dcce6cd — already in your branch'])
  })

  it('keeps the walks of a bare sha line it drops, so the history cap still sees the commit', () => {
    const start = (n: number): Spec => [
      'PrInProgress',
      {
        because: n === 0 ? 'submit' : 'retry',
        branch: 'studio',
        main: 'main',
        frozenSha: 'f0f0f0f',
        prBranch: 'studio-pr-2',
        tickets: [{ ticket: '1', mergeCommit: 'a1a1a1a', title: 't' }],
      },
    ]
    const m = model([
      start(0),
      ...sync('clean', 'dcce6cdaaaa', '0ab635bffff'),
      start(1),
      bs('already', 'dcce6cdaaaa', '1111111aaaa'),
      start(2),
      ...sync('clean', '2222222aaaa', '2222222bbbb'),
      start(3),
      ...sync('clean', '3333333aaaa', '3333333bbbb'),
    ])
    const mains = m.nodes.filter((n) => n.lane === 'main' && n.sha === 'dcce6cdaaaa')
    expect(mains).toHaveLength(1)
    expect(mains[0]!.lines.map((l) => l.text)).toEqual(['dcce6cd — already in this PR'])
    expect(mains[0]!.lines[0]!.walks).toHaveLength(2)
  })

  it('keeps a folded commit while any walk that said its lines is kept', () => {
    const walk = (n: number): Spec[] => [
      [
        'PrInProgress',
        {
          because: n === 0 ? 'submit' : 'retry',
          branch: 'studio',
          main: 'main',
          frozenSha: 'f0f0f0f',
          prBranch: 'studio-pr-2',
          tickets: [{ ticket: '1', mergeCommit: 'a1a1a1a', title: 't' }],
        },
      ],
      bs('already', '856398cdddd', '0ab635bffff'),
    ]
    const m = model([0, 1, 2, 3, 4].flatMap(walk))
    expect(m.words).toContain('earlier walks: 2')
    const at = (lane: string, sha: string) => m.nodes.find((n) => n.lane === lane && n.sha === sha)!
    expect(at('pr', '0ab635bffff').lines.map((l) => l.text)).toEqual(['sync: nothing to merge'])
    expect(at('main', '856398cdddd').lines.map((l) => l.text)).toEqual(['856398c — already in your branch'])
  })
})

describe('layoutBranches', () => {
  const frames: Record<string, Spec[]> = {
    review: [...inReview, mergedBack()],
    merged: [
      ...inReview,
      mergedBack(),
      ['PrMerged', { how: 'host', headSha: 'x', mergeSha: '1234567aaaa' }],
      ['PrCaughtUp', { mainSha: 'm2m2m2m', mergeCommit: 'cu' }],
    ],
    fixed: [
      ...inReview,
      mergedBack(),
      ['PrFixLanded', { ticket: '1371', mergeCommit: 'fx', title: 't' }],
      started('pr-fix'),
      ...sync('clean', 'e4c4ae6cccc', '9999999ffff'),
      step('build', '9999999ffff'),
      pushed('9999999ffff'),
      green,
      opened,
      mergedBack('9999999ffff', 'bbbbbbb1111'),
    ],
  }
  for (const [name, specs] of Object.entries(frames)) {
    it(`${name}: every line is at 45°, each lane runs forward, all of it fits`, () => {
      const d = layoutBranches(model(specs), 1000)
      // Never steeper than 45°: a dot a label's room pushed right keeps a run along its lane, then the 45°.
      for (const e of d.edges) expect(e.x2 - e.x1).toBeGreaterThanOrEqual(Math.abs(e.y2 - e.y1) - 1e-6)
      for (const lane of ['main', 'pr', 'personal']) {
        const xs = d.nodes.filter((n) => n.lane === lane).map((n) => n.x)
        for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeGreaterThan(xs[i - 1]!)
      }
      for (const n of d.nodes) {
        expect(n.x).toBeGreaterThanOrEqual(d.gutter)
        expect(n.x).toBeLessThanOrEqual(d.width)
      }
      // Labels are written whole, so a crowded frame widens the viewBox rather than overwrite itself; the SVG is drawn 1:1
      // in a scroll box, never scaled to the card.
      expect(d.width).toBeGreaterThanOrEqual(1000)
      expectNoCollisions(d)
    })
  }

  it('labels on one side of one lane do not overlap, and a hidden node draws nothing', () => {
    const d = layoutBranches(
      model([
        ...inReview,
        mergedBack(),
        ['PrMerged', { how: 'host', headSha: 'x', mergeSha: '1234567aaaa' }],
        ['PrCaughtUp', { mainSha: '7654321bbbb', mergeCommit: 'cu' }],
      ]),
      1000,
    )
    const main = d.nodes.filter((n) => n.lane === 'main' && shownLabel(n) !== '')
    for (let i = 1; i < main.length; i++)
      expect(main[i]!.x - main[i - 1]!.x).toBeGreaterThanOrEqual(shownLabel(main[i - 1]!).length * 6)
  })

  it('the PR lane alternates its labels above and below', () => {
    const d = layoutBranches(model([...inReview]), 1000)
    const flags = d.nodes.filter((n) => n.lane === 'pr' && !n.hidden && n.label !== '').map((n) => n.above)
    flags.forEach((f, i) => expect(f).toBe(i % 2 === 0))
  })
})

describe('the page draws it', () => {
  const recipe = {
    mode: 'team',
    branch: { main: 'main', personal: 'studio' },
    source: { assignee: { take: 'mine', login: 'steven-zhc' } },
    steps: { claim: [] },
    runtime: { agent: 'claude-code', limits: { attempt: { conflictResolutions: 3 } } },
  } as unknown as Recipe
  const html = (specs: readonly Spec[]) => {
    const evs = events(specs)
    const view = prPage({
      project: 'p',
      recipe,
      owner: 'o',
      pr: reducePr(evs),
      events: evs,
      draft: [],
      open: null,
      spend: null,
      stepNames: STEPS,
      now: new Date(Date.UTC(2026, 10, 23, 12)),
    })
    return renderToStaticMarkup(<PrDetail project="p" view={view} host={null} />)
  }

  it('names the lanes and gives each node a title', () => {
    const out = html([...inReview, mergedBack()])
    expect(out).toContain('studio-pr-2')
    expect(out).toContain('<title>ef8a4d6 merged back · ef8a4d6eeee</title>')
    expect(out).toContain('<title>6266142 frozen · 6266142aaaa</title>')
  })

  it('has no fixed caption and no overlapping "+ n more"', () => {
    const out = html([...inReview, mergedBack()])
    expect(out).not.toContain('merged back after each fix')
    expect(out).not.toMatch(/\+ \d+ more/)
  })

  it('says nothing-to-merge-back in words on frame 09', () => {
    const out = html([
      started(),
      ...sync('already', '590940cdddd', '6266142aaaa'),
      pushed('6266142aaaa'),
      draftOpened,
      ['PrChecked', { headSha: '6266142aaaa', verdict: 'green', checks: [{ name: 'c', state: 'success', url: '' }] }],
      opened,
    ])
    expect(out).toContain('nothing to merge back')
  })
})

describe('an empty Next PR drawing', () => {
  const evs = (specs: readonly Spec[]) => events(specs)
  const prev = (specs: readonly Spec[]) => reducePr(evs(specs))
  const at = (
    pr: ReturnType<typeof prev>,
    frozenSha: string | null,
    caughtUp: { sha: string; n: number | null } | null,
  ) =>
    prBranches(null, [], [], OPTS, {
      pr,
      codeHost: 'none',
      frozenSha,
      caughtUp,
      catchUpOwed: false,
      catchUpWaits: false,
    })!
  const added: Spec = ['PrDraftTicketAdded', { ticket: '1364', mergeCommit: 'aa', title: 'a' }]
  const submitted = prev([added, ['PrSubmitRequested', { by: 'h' }], started()])

  it('has no submit node, no PR lane and no word', () => {
    const m = at(submitted, '6266142aaaa', null)
    expect(m.nodes.map((n) => n.id)).not.toContain('submit')
    expect(m.prLane).toBe(false)
    expect(m.words).toEqual([])
  })
  it('marks the freeze commit, with a pointer from that dot', () => {
    const m = at(submitted, '6266142aaaa', null)
    const dot = m.nodes[0]!
    expect(dot.label).toBe('6266142 frozen for PR 2')
    expect(m.pointer).toEqual({ from: dot.id, text: 'PR 2' })
    expect(m.now).toBe(dot.id)
  })
  it('names a PR the code host has numbered by that number, in the label and the pointer', () => {
    const draftSix: Spec = ['PrDraftOpened', { number: 6, nodeId: 'N', url: 'https://x/pull/6', found: 'opened' }]
    const open: Spec = ['PrOpened', { host: 'github', number: 6, url: 'https://x/pull/6' }]
    const m = at(
      prev([added, ['PrSubmitRequested', { by: 'h' }], started(), draftSix, green, open]),
      '6266142aaaa',
      null,
    )
    expect(m.nodes[0]!.label).toBe('6266142 frozen for PR #6')
    expect(m.pointer).toEqual({ from: m.nodes[0]!.id, text: 'PR #6' })
  })
  it('marks the caught-up commit instead when there is one', () => {
    const m = at(submitted, '6266142aaaa', { sha: 'abcdef1234', n: 1 })
    expect(m.nodes[0]!.label).toBe('abcdef1 caught up with main')
    expect(m.pointer?.from).toBe(m.nodes[0]!.id)
  })
  it('has no pointer for a closed PR', () => {
    const closed = prev([added, ['PrSubmitRequested', { by: 'h' }], started(), ['PrClosed', { by: 'h', why: 'x' }]])
    expect(at(closed, null, null).pointer).toBeNull()
  })
  it('marks the first freeze, not a later walk', async () => {
    // PrState.frozenSha is the latest walk's: the drawing must get the first PrInProgress's, through the page's own read.
    const later: Spec = ['PrInProgress', { ...(started().at(1) as object), frozenSha: 'bbbbbbbbbbb' }] as Spec
    const evs = events([added, ['PrSubmitRequested', { by: 'h' }], started(), later])
    const state = reducePr(evs)
    expect(state.frozenSha).toBe('bbbbbbbbbbb')
    const p = await Effect.runPromise(previousOf([], [{ n: 2, pr: state }], () => Effect.succeed(evs), 'none'))
    const m = prBranches(null, [], [], OPTS, p!)!
    expect(m.nodes[0]!.label).toBe(`${p!.frozenSha!.slice(0, 7)} frozen for PR 2`)
    expect(m.nodes[0]!.sha).toBe(p!.frozenSha)
    expect(m.nodes[0]!.sha).not.toBe('bbbbbbbbbbb')
  })
})

describe('laneName', () => {
  it('keeps a name that fits whole, and cuts a long one at its head, keeping the tail and the whole in the title', () => {
    expect(laneName('steven-zhc/foundry-pr-1', 40)).toEqual({
      text: 'steven-zhc/foundry-pr-1',
      title: 'steven-zhc/foundry-pr-1',
    })
    const cut = laneName('steven-zhc/foundry-pr-1', 10)
    expect(cut).toEqual({ text: '…ndry-pr-1', title: 'steven-zhc/foundry-pr-1' })
    expect([...cut.text]).toHaveLength(10)
  })
})

describe('a label that would lie on a line', () => {
  const node = (id: string, lane: 'main' | 'pr' | 'personal', label: string): BranchModel['nodes'][number] => ({
    id,
    lane,
    kind: 'done',
    label,
    sha: null,
    walk: 1,
    lines: [{ text: label, walks: [1] }],
  })
  const base = (nodes: BranchModel['nodes'], edges: BranchModel['edges']): BranchModel => ({
    lanes: { main: 'main', personal: 'studio', pr: 'studio-pr-1', gone: false },
    nodes,
    edges,
    brace: null,
    now: null,
    words: [],
    prLane: true,
    pointer: null,
  })

  it('goes to the other side of its lane, and stays where it was in x', () => {
    const m = base(
      [node('p', 'pr', 'a label long enough to lie across its own connector'), node('m', 'main', 'merged')],
      [{ from: 'p', to: 'm', kind: 'merge', state: 'done' }],
    )
    const d = layoutBranches(m, 1000)
    const p = d.nodes[0]!
    expect(p.above).toBe(false)
    expect(p.x).toBe(d.gutter + 24)
    expectNoCollisions(d)
  })
})

describe('a cycle through lane order', () => {
  it('settles well before the ceiling when a diagonal, a lane chain and a back-pull meet', () => {
    const nd = (id: string, lane: 'main' | 'pr' | 'personal', label: string): BranchModel['nodes'][number] => ({
      id,
      lane,
      kind: 'done',
      label,
      sha: null,
      walk: 1,
      lines: [{ text: label, walks: [1] }],
    })
    const m: BranchModel = {
      lanes: { main: 'main', personal: 'studio', pr: 'studio-pr-1', gone: false },
      nodes: [
        nd('m', 'main', 'main'),
        nd('p', 'pr', 'ready'),
        nd('c', 'personal', 'caught up with main'),
        nd('b', 'personal', 'merged back'),
      ],
      edges: [
        { from: 'm', to: 'c', kind: 'catch-up', state: 'done' },
        { from: 'p', to: 'b', kind: 'merge', state: 'done' },
      ],
      brace: null,
      now: null,
      words: [],
      prLane: true,
      pointer: null,
    }
    const d = layoutBranches(m, 1000)
    expect(d.passes).toBeLessThan(50)
    expect(d.width).toBeLessThan(2000)
  })
})
