/**
 * `waitWords` against one example of each of `WaitReason`'s variants —
 * the values a card showed before 0118's model replaced `Hold` (#502).
 */
import { describe, expect, it } from 'vitest'

import { baseRedText, SETUP_HOLD_TEXT, unavailableText, waitWords } from '../src/wait-words.ts'
import { recommendedResolution, type WaitReason } from '../src/wait.ts'

describe('waitWords', () => {
  it('reads an OwnQuestion bare — no run, no step to prefix with', () => {
    const reason: WaitReason = { _tag: 'OwnQuestion', question: 'which design?', by: 'human:steven' }
    expect(waitWords(reason)).toEqual({
      line: 'which design?',
      short: null,
      needs: 'judgement',
      diagnosis: null,
    })
  })

  it('composes the step prefix for AgentQuestion, from the run it belongs to', () => {
    const reason: WaitReason = {
      _tag: 'AgentQuestion',
      run: { runId: 'pass-1' },
      step: 'design',
      questions: [],
      said: 'which base?',
    }
    const cols = waitWords(reason)
    expect(cols.line).toBe('the `design` step asked: which base?')
    expect(cols.needs).toBe('judgement')
    expect(cols.diagnosis).toEqual({
      what: 'the `design` step asked: which base?',
      done: null,
      raw: 'which base?',
      recommendation: null,
    })
  })

  it('composes the step prefix for SignoffRequired, and recommends approve only at merge with no live findings', () => {
    const declared: WaitReason = {
      _tag: 'SignoffRequired',
      run: { runId: 'pass-1' },
      step: 'proposed',
      action: 'sign-off',
      question: 'go ahead?',
    }
    expect(waitWords(declared).line).toBe('ready to land — go ahead?')
    expect(waitWords(declared).diagnosis?.recommendation).toBeNull()

    const injected: WaitReason = {
      _tag: 'SignoffRequired',
      run: { runId: 'pass-1' },
      step: 'merge',
      action: 'no-merge',
      question: '--no-merge',
    }
    expect(waitWords(injected, { branch: '', base: '', findings: [] }).diagnosis?.recommendation).toEqual({
      action: 'approve',
      why: 'every step passed on this diff; approving merges what this run produced',
    })
    const finding = { severity: 'minor', file: 'x.ts', line: 1, claim: 'c', failureScenario: 's' } as const
    expect(waitWords(injected, { branch: '', base: '', findings: [finding] }).diagnosis?.recommendation).toBeNull()
  })

  it('names a held pass in one sentence, short name included', () => {
    const run = { runId: 'pass-1' }
    const setup: WaitReason = {
      _tag: 'SignoffRequired',
      run,
      step: 'proposed',
      action: 'human',
      question: SETUP_HOLD_TEXT,
    }
    expect(waitWords(setup)).toMatchObject({
      line: 'ready to land — the recipe asks you to approve each attempt',
      short: 'ready to land',
    })
    const repair: WaitReason = { ...setup, step: 'merge', question: 'a repair is waiting on you' }
    expect(waitWords(repair).line).toBe('ready to land — a repair is waiting on you')
    expect(waitWords({ ...setup, question: '  ' }).line).toBe('ready to land')
  })

  it('vetoes the merge recommendation on a SignoffRequired carrying a live finding', () => {
    const finding = { severity: 'major' as const, file: 'x.ts', line: 4, claim: 'claim', failureScenario: 'scenario' }
    const reason: WaitReason = {
      _tag: 'SignoffRequired',
      run: { runId: 'pass-1' },
      step: 'merge',
      action: 'no-merge',
      question: '--no-merge',
    }
    expect(waitWords(reason, { branch: '', base: '', findings: [finding] }).diagnosis?.recommendation).toBeNull()
  })

  it('composes the step prefix for FixerDisagrees, with needs judgement and no recommendation', () => {
    const reason: WaitReason = {
      _tag: 'FixerDisagrees',
      run: { runId: 'pass-1' },
      said: 'the findings describe a tradeoff, not a bug',
    }
    const cols = waitWords(reason)
    expect(cols.line).toBe('the `implement` step declined: the findings describe a tradeoff, not a bug')
    expect(cols.needs).toBe('judgement')
    expect(cols.diagnosis?.recommendation).toBeNull()
  })

  it('names FixerDisagrees with a generic line when the fixing agent said nothing', () => {
    const reason: WaitReason = { _tag: 'FixerDisagrees', run: { runId: 'pass-1' }, said: null }
    expect(waitWords(reason).line).toBe('the `implement` step declined: the fixing agent committed nothing')
  })

  it('composes the ProposedEscalated/ReviewFindings line, since branch/base are not on a WaitReason alone', () => {
    const reason: WaitReason = {
      _tag: 'ProposedEscalated',
      run: { runId: 'pass-1' },
      proposal: {
        _tag: 'ReviewFindings',
        findings: [{ severity: 'blocker', file: 'x.ts', line: 1, claim: 'c', failureScenario: 's' }],
      },
      because: { _tag: 'NotAsked' },
    }
    const cols = waitWords(reason, { branch: 'agent/1', base: 'main', findings: [] })
    expect(cols.line).toBe('agent/1 into main is waiting on you. c')
    expect(cols.needs).toBe('judgement')
    // A live finding vetoes the good-wait recommendation.
    expect(cols.diagnosis?.recommendation).toBeNull()
  })

  it('reads a ProposedEscalated/MergeConflict through diagnoseRefusal, same as MergeRefused carries for the same reason', () => {
    const reason: WaitReason = {
      _tag: 'ProposedEscalated',
      run: { runId: 'pass-1' },
      proposal: {
        _tag: 'MergeConflict',
        output: 'CONFLICT (content): Merge conflict in a.ts',
        paths: ['a.ts'],
        baseSha: 'a'.repeat(40),
        headSha: 'b'.repeat(40),
      },
      because: { _tag: 'NotAsked' },
    }
    const cols = waitWords(reason, { branch: 'agent/1', base: 'main', findings: [] })
    expect(cols.diagnosis?.recommendation).toEqual({
      action: 'requeue',
      why: 'it is cut from a base that has since moved, so a fresh attempt starts from where the base is now',
    })
    expect(cols.diagnosis?.done).toContain('No agent was bought')
  })

  it('reads a ProposedEscalated/VerifyRed through diagnoseRefusal, with no recommendation', () => {
    const reason: WaitReason = {
      _tag: 'ProposedEscalated',
      run: { runId: 'pass-1' },
      proposal: { _tag: 'VerifyRed', output: 'exit 2' },
      because: { _tag: 'NotAsked' },
    }
    const cols = waitWords(reason, { branch: 'agent/1', base: 'main', findings: [] })
    expect(cols.diagnosis?.recommendation).toBeNull()
    expect(cols.diagnosis?.done).toContain('No agent was bought')
  })

  it('recommends nothing on a ProposedEscalated/ReviewEmpty, since a review that refused did not pass (#1691)', () => {
    const reason: WaitReason = {
      _tag: 'ProposedEscalated',
      run: { runId: 'pass-1' },
      proposal: { _tag: 'ReviewEmpty', said: '', findings: [] },
      because: { _tag: 'NotAsked' },
    }
    expect(waitWords(reason, { branch: 'agent/1', base: 'main', findings: [] }).diagnosis?.recommendation).toBeNull()
  })

  it('recommends nothing on a ReviewEmpty whose review action threw (#1691)', () => {
    const reason: WaitReason = {
      _tag: 'ProposedEscalated',
      run: { runId: 'pass-1' },
      proposal: { _tag: 'ReviewEmpty', said: 'the review action threw: worktree restore failed', findings: [] },
      because: { _tag: 'NotAsked' },
    }
    expect(waitWords(reason, { branch: 'agent/1', base: 'main', findings: [] }).diagnosis?.recommendation).toBeNull()
  })

  it('recommends nothing on a ProposedEscalated/ReviewFindings with no findings (#1691)', () => {
    const reason: WaitReason = {
      _tag: 'ProposedEscalated',
      run: { runId: 'pass-1' },
      proposal: { _tag: 'ReviewFindings', findings: [] },
      because: { _tag: 'NotAsked' },
    }
    expect(waitWords(reason, { branch: 'agent/1', base: 'main', findings: [] }).diagnosis?.recommendation).toBeNull()
  })

  it('composes the step prefix for CheckRefused, with needs acknowledgement', () => {
    const reason: WaitReason = {
      _tag: 'CheckRefused',
      run: { runId: 'pass-1' },
      step: 'merge',
      action: 'check',
      evidence: 'pnpm test exited 2',
      findings: [],
    }
    const cols = waitWords(reason)
    expect(cols.line).toBe('the `merge` step refused: pnpm test exited 2')
    expect(cols.needs).toBe('acknowledgement')
    expect(cols.diagnosis?.recommendation).toBeNull()
  })

  it('composes the step prefix for AgentCrashed, with its own word', () => {
    const reason: WaitReason = {
      _tag: 'AgentCrashed',
      run: { runId: 'pass-1' },
      step: 'implement',
      cause: 'crash',
      detail: 'the agent crashed',
    }
    expect(waitWords(reason).line).toBe('the `implement` step did-not-finish: the agent crashed')
  })

  it('composes the step prefix for SetupRefused', () => {
    const reason: WaitReason = {
      _tag: 'SetupRefused',
      run: { runId: 'pass-1' },
      step: 'prepared',
      action: 'cold-reviewer',
      why: 'the cold reviewer had no settings file',
    }
    const cols = waitWords(reason)
    expect(cols.line).toBe('the `prepared` step refused: the cold reviewer had no settings file')
    expect(cols.diagnosis?.raw).toBe('the cold reviewer had no settings file')
  })

  it("keeps MergeRefused's own `reason: raw` line, unprefixed by a step", () => {
    const reason: WaitReason = {
      _tag: 'MergeRefused',
      run: { runId: 'pass-1' },
      reason: 'dirty-base',
      raw: 'the branch does not merge into main',
    }
    const cols = waitWords(reason)
    expect(cols.line).toBe('dirty-base: the branch does not merge into main')
    expect(cols.needs).toBe('acknowledgement')
    expect(cols.diagnosis?.raw).toBe('the branch does not merge into main')
  })

  it("keeps BudgetExhausted's own `cause: detail` line, and recommends requeue", () => {
    const reason: WaitReason = {
      _tag: 'BudgetExhausted',
      run: { runId: 'pass-1' },
      cause: 'out-of-turns',
      detail: '151 turns, and the recipe allows 151',
    }
    const cols = waitWords(reason)
    expect(cols.line).toBe('out-of-turns: 151 turns, and the recipe allows 151')
    expect(cols.diagnosis?.what).toContain('scope alarm')
    expect(cols.diagnosis?.recommendation).toEqual({
      action: 'requeue',
      why: 'narrow or split the ticket first; started again as written, it buys another run to the same limit',
    })
  })

  it('appends the unpushed parenthetical to diagnosis.what, never to question', () => {
    const reason: WaitReason = {
      _tag: 'CheckRefused',
      run: { runId: 'pass-1', unpushed: { branch: 'agent/1', said: 'stale info' } },
      step: 'merge',
      action: 'check',
      evidence: 'pnpm test exited 2',
      findings: [],
    }
    const cols = waitWords(reason)
    expect(cols.line).toBe('the `merge` step refused: pnpm test exited 2')
    expect(cols.diagnosis?.what).toBe(
      'the `merge` step refused: pnpm test exited 2 (and agent/1 was not pushed: stale info)',
    )
  })

  describe('a build refusal the base shares (#744)', () => {
    const reason: WaitReason = {
      _tag: 'ProposedEscalated',
      run: { runId: 'pass-1' },
      proposal: { _tag: 'BuildRed', output: 'head output' },
      because: {
        _tag: 'BaseRed',
        command: 'uv run mypy .',
        base: 'main',
        baseSha: '672971d0000000000000000000000000000000aa',
        evidence: 'Found 58 errors in 6 files',
      },
    }

    it('says which check is red on which base, and shows the base evidence rather than the head output', () => {
      const cols = waitWords(reason, { branch: 'agent/1', base: 'main', findings: [] })
      expect(cols.line).toContain('base is red: `uv run mypy .`')
      expect(cols.line).toContain('main at 672971d')
      expect(cols.diagnosis?.raw).toBe('Found 58 errors in 6 files')
    })

    it('says only the facts: no fix ticket, no way back, no command (#1837)', () => {
      const why = waitWords(reason, { branch: 'agent/1', base: 'main', findings: [] }).line
      expect(why).toContain('base is red: `uv run mypy .`')
      expect(why).not.toContain('start-new-attempt')
      expect(why).not.toContain('by itself')
      expect(why).not.toContain('fix(base)')
    })

    it('recommends a requeue, and leaves a BuildRed with any other because as it was', () => {
      expect(recommendedResolution(reason, { _tag: 'NotNeeded' })).toBe('StartNewAttempt')
      const other: WaitReason = { ...reason, because: { _tag: 'NotAsked' } } as WaitReason
      expect(recommendedResolution(other, { _tag: 'NotNeeded' })).not.toBe('StartNewAttempt')
    })
  })

  it('recommends nothing for a refused land whose branch was not pushed, since approve is not offered (#1029)', () => {
    const run = { runId: 'pass-1', unpushed: { branch: 'agent/1', said: 'timed out' } }
    const reason = { _tag: 'MergeRefused', run, reason: 'unreachable', raw: 'x' } as WaitReason
    const cols = waitWords(reason, { branch: 'agent/1', base: 'main', findings: [] })
    expect(cols.diagnosis?.what).toContain('origin could not be reached')
    expect(cols.diagnosis?.recommendation).toBeNull()
    const pushed = { ...reason, run: { runId: 'pass-1' } } as WaitReason
    expect(waitWords(pushed, { branch: 'agent/1', base: 'main', findings: [] }).diagnosis?.recommendation?.action).toBe(
      'approve',
    )
  })
})

describe('unavailableText (#1447)', () => {
  it('keeps the recipe sentence for a ceiling without `by`, as an event written before it reads', () => {
    expect(unavailableText({ id: 'fix-lines', because: { _tag: 'CeilingReached', ceiling: 'refusalFixes' } })).toBe(
      'the judge chose `fix-lines`, and `refusalFixes` is spent',
    )
  })

  it("names the person's grant when the grant capped it", () => {
    const text = unavailableText({
      id: 'restart',
      because: { _tag: 'CeilingReached', ceiling: 'newAttempts', by: 'grant' },
    })
    expect(text).toContain('the round a person granted is used')
    expect(text).not.toContain('is spent')
  })

  describe('EnvironmentFailed', () => {
    const words = (extra: Record<string, unknown>) =>
      waitWords({
        _tag: 'ProposedEscalated',
        run: { runId: 'pass-1' },
        proposal: { _tag: 'EnvironmentFailed', from: 'review', said: 'the review action could not go on', ...extra },
        because: { _tag: 'NotAsked' },
      } as unknown as WaitReason)

    it('says environment failure with the port words, retries and repair', () => {
      const w = words({ detail: 'gh: not logged in', retries: 3, repair: 'gh auth login' })
      expect(w.line).toBe(
        'environment failure at the `review` step: gh: not logged in (after 3 retries). Repair: `gh auth login`',
      )
      expect(w.line).not.toContain('refused')
      expect(w.diagnosis?.recommendation).toBeNull()
    })

    it('reads said alone', () => {
      const w = words({ from: 'build', said: 'the dev server did not answer' })
      expect(w.line).toBe('environment failure at the `build` step: the dev server did not answer')
      expect(w.line).not.toContain('refused')
      expect(w.diagnosis?.recommendation).toBeNull()
    })

    it('prints no retries at 0 and no repair when null', () => {
      const w = words({ detail: 'boom', retries: 0, repair: null })
      expect(w.line).toBe('environment failure at the `review` step: boom')
      expect(w.line).not.toContain('refused')
      expect(w.diagnosis?.recommendation).toBeNull()
    })

    it('falls back to said when detail is empty', () => {
      const w = words({ detail: '  ', said: 'it broke' })
      expect(w.line).toBe('environment failure at the `review` step: it broke')
      expect(w.line).not.toContain('refused')
      expect(w.diagnosis?.recommendation).toBeNull()
    })
  })
})

describe('baseRedText (#1837)', () => {
  const because = { command: 'pnpm test', base: 'main', baseSha: '672971d0000000000000000000000000000000aa' }

  it('names the fix ticket, and both ways back, and sends a person nowhere', () => {
    const text = baseRedText(because, { externalRef: '212' })
    expect(text).toContain('base is red: `pnpm test`')
    expect(text).toContain('#212')
    expect(text).toContain('main moves')
    expect(text).toContain('build command')
    expect(text).not.toContain('start-new-attempt')
    expect(text).not.toMatch(/make .* pass it/)
  })

  it('says a fix ticket is being opened when there is none yet', () => {
    const text = baseRedText(because, null)
    expect(text).toContain('Lingtai opens a fix(base) ticket')
    expect(text).toContain('build command')
    expect(text).not.toContain('#')
    expect(text).not.toContain('start-new-attempt')
  })
})
