import { ProjectFiles } from '@lingtai/project'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { previewSetup } from '../src/apply-setup.ts'
import { personalFix } from '../src/personal-branch.ts'
import { END_ACTIONS, refusalOf, type SetupForm, setupAnswers, setupChanges, triageNote } from '../src/setup-answers.ts'

/** #978: the preview a person reads lists the steps in the order the loop reaches them. */
describe('the preview of a new GitHub recipe', () => {
  it('lists prepared, implement, build, review, proposed, end in that order', async () => {
    const form: SetupForm = {
      project: 'repo',
      target: { kind: 'github', owner: 'o', repo: 'r' } as SetupForm['target'],
      base: 'main',
      remote: null,
      install: 'pnpm install',
      checks: [{ name: 'test', run: 'pnpm test' }],
      writer: 'claude-code',
      reviewer: 'claude-code',
      discuss: '',
      signedIn: [],
      tickets: 'github',
      kinds: ['bug'],
      heldBy: '',
      closeOnEnd: true,
      personApprovesMerge: true,
      limits: { turns: 50, wall: '1h', refusalFixes: 3, conflictResolutions: 3, newAttempts: 2 },
      turnsUnbounded: false,
      mode: 'solo',
      personal: '',
      login: null,
      sandbox: null,
    }
    const files = { read: () => Promise.resolve(null), replace: () => Promise.resolve() }
    const text = await Effect.runPromise(
      previewSetup({ home: '/h/.lingtai' }, setupAnswers(form)).pipe(Effect.provideService(ProjectFiles, files)),
    )
    const at = ['prepared', 'implement', 'build', 'review', 'proposed', 'end'].map((k) => text.indexOf(`\n  ${k}:`))
    expect(at.every((i) => i > 0)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
  })
})

describe('the team form (#1325)', () => {
  const base: SetupForm = {
    project: 'foundry',
    target: { kind: 'github', owner: 'steven-zhc', repo: 'foundry' },
    base: 'main',
    remote: null,
    install: '',
    checks: [],
    writer: 'claude-code',
    reviewer: 'none',
    discuss: '',
    signedIn: [],
    tickets: 'github',
    kinds: ['bug'],
    heldBy: '',
    closeOnEnd: false,
    personApprovesMerge: false,
    limits: { turns: 300, wall: '1h', refusalFixes: 3, conflictResolutions: 3, newAttempts: 1 },
    turnsUnbounded: false,
    sandbox: null,
    mode: 'team',
    personal: 'steven-zhc/foundry',
    login: 'steven-zhc',
  }

  it('accepts steven-zhc/foundry', () => {
    expect(refusalOf(base)).toBeNull()
  })

  it.each([
    ['Main', 'is the main branch'],
    ['steven/foundry..old', 'cannot contain ..'],
    ["Steven's MacBook Pro", 'cannot contain a space'],
  ])('refuses %s by name', (personal, why) => {
    expect(refusalOf({ ...base, personal })).toContain(why)
  })

  it('refuses no login on GitHub, by name, and asks none of a directory', () => {
    expect(refusalOf({ ...base, login: null })).toContain('GitHub login')
    expect(
      refusalOf({ ...base, target: { kind: 'local', path: '/x' }, base: 'main', login: null, tickets: 'db' }),
    ).toBeNull()
  })

  it('writes mode, the personal branch and the assignee', () => {
    const paths = setupChanges(base).map((c) => c.path.join('.'))
    expect(paths).toEqual(expect.arrayContaining(['mode', 'branch.personal', 'source.assignee']))
  })

  it('a retry as solo removes branch.personal rather than leaving it', () => {
    const solo = setupChanges({ ...base, mode: 'solo' }, true)
    expect(solo.find((c) => c.path.join('.') === 'branch.personal')).toEqual({
      path: ['branch', 'personal'],
      value: undefined,
    })
    expect(solo.find((c) => c.path.join('.') === 'mode')?.value).toBe('solo')
    // and Team's assignee filter goes with it: Solo takes every ticket
    expect(solo.find((c) => c.path.join('.') === 'source.assignee')?.value).toEqual({ take: 'all' })
  })

  it('suggests a fix for a name git refuses', () => {
    expect(personalFix("Steven's MacBook Pro")).toBe('steven-s-macbook-pro')
    expect(personalFix('steven-zhc/foundry')).toBeNull()
  })
})

describe('the findings judge (#1448)', () => {
  const form: SetupForm = {
    project: 'repo',
    target: { kind: 'github', owner: 'o', repo: 'r' } as SetupForm['target'],
    base: 'main',
    remote: null,
    install: '',
    checks: [],
    writer: 'codex',
    reviewer: 'none',
    discuss: '',
    signedIn: [],
    tickets: 'github',
    kinds: ['bug'],
    heldBy: '',
    closeOnEnd: false,
    personApprovesMerge: true,
    limits: { turns: 300, wall: '1h', refusalFixes: 6, conflictResolutions: 3, newAttempts: 1 },
    turnsUnbounded: false,
    sandbox: null,
    mode: 'solo',
    personal: '',
    login: null,
  }
  const proposedOf = (f: SetupForm, rewrite = false) =>
    setupChanges(f, rewrite).find((c) => c.path.join('.') === 'steps.proposed')?.value

  it('names the writer as the judge for findings, after the hold', () => {
    expect(proposedOf(form)).toEqual([
      expect.objectContaining({ human: expect.any(String) }),
      { name: 'send findings back to the writer', judge: 'codex', when: 'findings' },
    ])
    expect(proposedOf({ ...form, personApprovesMerge: false })).toEqual([
      { name: 'send findings back to the writer', judge: 'codex', when: 'findings' },
    ])
  })

  it('writes the same list on a rewrite, and nothing where the writer cannot judge', () => {
    expect(proposedOf({ ...form, personApprovesMerge: false }, true)).toEqual(
      proposedOf({ ...form, personApprovesMerge: false }),
    )
    expect(proposedOf({ ...form, writer: 'copilot', personApprovesMerge: false })).toBeUndefined()
  })
})

describe('a local project seeds steps.end like a GitHub one (#1562)', () => {
  const local: SetupForm = {
    project: 'repo',
    target: { kind: 'local', path: '/w/repo' } as SetupForm['target'],
    base: 'lingtai-base',
    remote: '/w/repo',
    install: '',
    checks: [],
    writer: 'codex',
    reviewer: 'none',
    discuss: '',
    signedIn: [],
    tickets: 'db',
    kinds: ['bug'],
    heldBy: '',
    closeOnEnd: true,
    personApprovesMerge: false,
    limits: { turns: 300, wall: '1h', refusalFixes: 6, conflictResolutions: 3, newAttempts: 1 },
    turnsUnbounded: false,
    sandbox: null,
    mode: 'solo',
    personal: '',
    login: null,
  }
  const endOf = (f: SetupForm, rewrite = false) =>
    setupChanges(f, rewrite).find((c) => c.path.join('.') === 'steps.end')?.value

  it('writes END_ACTIONS when ticked', () => {
    expect(endOf(local)).toEqual(END_ACTIONS)
  })

  it('writes nothing when unticked, and [] on a retry', () => {
    expect(endOf({ ...local, closeOnEnd: false })).toBeUndefined()
    expect(endOf({ ...local, closeOnEnd: false }, true)).toEqual([])
  })
})

describe('the triage block of a new recipe (#1684)', () => {
  const form = (writer: string, local: boolean, signedIn: string[]): SetupForm => ({
    project: 'repo',
    target: local ? { kind: 'local', path: '/x/repo' } : { kind: 'github', owner: 'o', repo: 'r' },
    base: 'main',
    remote: local ? '/x/repo' : null,
    install: '',
    checks: [],
    writer,
    reviewer: 'none',
    discuss: '',
    signedIn,
    tickets: local ? 'db' : 'github',
    kinds: ['bug'],
    heldBy: '',
    closeOnEnd: false,
    personApprovesMerge: false,
    limits: { turns: 300, wall: '1h', refusalFixes: 3, conflictResolutions: 3, newAttempts: 1 },
    turnsUnbounded: false,
    sandbox: null,
    mode: 'solo',
    personal: '',
    login: null,
  })
  const triageOf = (f: SetupForm, rewrite = false) => setupChanges(f, rewrite).find((c) => c.path[0] === 'triage')

  it.each([true, false])('names the implement runtime, local %s', (local) => {
    expect(triageOf(form('claude-code', local, []))?.value).toEqual({ agent: 'claude-code' })
    expect(triageOf(form('codex', local, []))?.value).toEqual({ agent: 'codex', tools: 'full' })
  })

  it('falls back to claude-code when the writer cannot triage and it is signed in', () => {
    expect(triageOf(form('copilot', false, ['claude-code']))?.value).toEqual({ agent: 'claude-code' })
  })

  it('writes none when the writer cannot triage and claude-code is not signed in', () => {
    expect(triageOf(form('copilot', false, ['codex']))).toBeUndefined()
  })

  it('never gives a recipe already on disk the block', () => {
    expect(triageOf(form('claude-code', false, []), true)).toBeUndefined()
  })
})

describe('the sentence for a triage that is off (#1684)', () => {
  it('is said where the writer cannot triage and claude-code is not signed in', () => {
    expect(triageNote({ writer: 'copilot', signedIn: ['codex'] }, false)).toContain('no triage')
  })

  it('is not said where a block is written, or where the recipe is already on disk', () => {
    expect(triageNote({ writer: 'copilot', signedIn: ['claude-code'] }, false)).toBeNull()
    expect(triageNote({ writer: 'claude-code', signedIn: [] }, false)).toBeNull()
    expect(triageNote({ writer: 'copilot', signedIn: [] }, true)).toBeNull()
  })
})
