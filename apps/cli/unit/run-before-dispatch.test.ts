/**
 * `lingtai run` states the runtime and the pass ceiling before it claims
 * anything (`#348`).
 *
 * `statedBeforeDispatch` is pure, and that is the point: `run()` has no seam
 * to drive to its first dispatch under the unit half (0060 §1) —
 * `hasGitHubApp` reads `~/.lingtai/config.yml`, `loadProject` reads the log,
 * `createGitHubClient` reaches the network, and the runtime a step names is
 * built inline rather than through an injectable factory. So this holds the
 * two claims the checkboxes ask for: what the lines say, built off a recipe
 * resolved through the recipe package's own path rather than a hand-written
 * object, and where the call sits in `run.ts`'s own source — the same
 * technique `unit/run-pause.test.ts` already uses on `lingtai.ts`.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { limitedReason, PERSON_ASKS, type WaitReason } from '@lingtai/domain/wait'
import { repoRoot } from '@lingtai/env'
import { paintOn } from '@lingtai/env/colour'
import { resolveRecipe, type ResolvedRecipe } from '@lingtai/recipe'
import { describe, expect, it } from 'vitest'

import { heldLines, statedBeforeDispatch } from '../src/run.ts'

const ESC = String.fromCharCode(27)
const plain = paintOn({ isTTY: false })

async function recipeFrom(yaml: string): Promise<ResolvedRecipe> {
  return resolveRecipe(async () => yaml, 'main')
}

const COMMON = `
version: 2
branch:
  main: main
source:
  kinds: [bug]
env:
  plantAt: .env.local
runtime:
  agent: claude-code
`

const ONLY_IMPLEMENT = `${COMMON}
steps:
  implement:
    - name: write it
      agent: claude-code
      prompt: go
`

const DESIGN_AND_REVIEW = `${COMMON}
steps:
  design:
    - name: shape it
      agent: claude-code
      prompt: shape
  implement:
    - name: write it
      agent: claude-code
      prompt: go
  review:
    - name: cold review
      agent: claude-code
      prompt: read
`

const RUNTIME_JUDGE_AT_PROPOSED = `${COMMON}
steps:
  implement:
    - name: write it
      agent: claude-code
      prompt: go
  proposed:
    - name: route it
      judge: claude-code
      when: findings
`

describe('statedBeforeDispatch', () => {
  it('names the runtime, the account and the pass ceiling, with no further-runs line when nothing besides implement dispatches', async () => {
    const resolved = await recipeFrom(ONLY_IMPLEMENT)
    const lines = statedBeforeDispatch(resolved.recipe, plain)

    expect(lines[0]).toMatch(/^runtime {2}claude-code — /)
    expect(lines.join('\n')).not.toContain(ESC)
    expect(lines[0]).toContain('signed in to on this machine')
    // `attemptCeiling`'s own sentence, verbatim — `runtime.limits` defaults to
    // 6 refusal fixes, 6 conflict resolutions and 2 new attempts (0108 §8).
    expect(lines[1]).toContain('up to 53 implement runs a ticket')
    expect(lines[1]).toContain('a spent attempt starts the ticket over from the base up to 2 times')

    // Nothing besides `implement` dispatches, so no further-runs line at all.
    expect(lines.some((l) => l.includes('not in that sentence'))).toBe(false)
    expect(lines.some((l) => l.includes('runtime judge'))).toBe(false)
  })

  it('says design and review are further agent runs, not counted in the ceiling sentence', async () => {
    const resolved = await recipeFrom(DESIGN_AND_REVIEW)
    const lines = statedBeforeDispatch(resolved.recipe)
    const said = lines.join('\n')

    expect(said).toContain('not in that sentence: an agent run at design, review')
    expect(said).toContain('each its own run on the same account')
  })

  it('words a runtime judge with "may", since it only runs when its `when:` matches', async () => {
    const resolved = await recipeFrom(RUNTIME_JUDGE_AT_PROPOSED)
    const lines = statedBeforeDispatch(resolved.recipe)
    const said = lines.join('\n')

    expect(said).toContain('a runtime judge at proposed may run')
    expect(said).not.toContain('not in that sentence: an agent run at proposed')
  })

  it("does not change `attemptCeiling`'s own output", async () => {
    const resolved = await recipeFrom(ONLY_IMPLEMENT)
    const lines = statedBeforeDispatch(resolved.recipe)
    // `0070 §8`'s rule: empty is today's string, character for character.
    // What `lingtai add` prints for the same recipe, minus its leading label.
    expect(lines[1]).toBe(
      'an attempt up to 53 implement runs a ticket — 3 attempts of 16 runs (an attempt is the work, ' +
        '6 refusal fixes back to the agent carrying what refused it, 6 conflict resolutions, and up to 3 ' +
        'reruns of a run an API error cut off) and up to 5 answers to a person — 2h and 300 turns each, so at ' +
        'most 106h. a spent attempt starts the ticket over from the base up to 2 times before it is yours. ' +
        'other agent steps are not in this figure, each with a bound of its own: design runs once an attempt and ' +
        "again each time a person's answer continues it, within runtime.limits.run (wall " +
        'and turns) a run unless its step narrows them; review runs once after each implement and once more ' +
        "after a base-branch merge that touched the branch's files, within runtime.limits.run (wall and turns) " +
        'a run unless its step narrows them; a judge is asked once per refusal it is declared for, within ' +
        'runtime.limits.run (wall and turns) a run unless its step narrows them; triage runs within triage.limits, which is not runtime.limits.run and is not changed by it',
    )
  })
})

describe('where `run.ts` calls it', () => {
  it('states it before both the queue and the nominated-issue branches dispatch', async () => {
    const source = await readFile(join(repoRoot(), 'apps/cli/src/run.ts'), 'utf8')
    // The call site, not the declaration above it — `statedBeforeDispatch(` on
    // its own would match the `export function` line, which precedes
    // everything in the file and would prove nothing about the call's place.
    const stated = source.indexOf('statedBeforeDispatch(resolved.recipe)')
    const queue = source.indexOf('runQueue(')
    const once = source.indexOf('runOnce(')

    expect(stated).toBeGreaterThan(-1)
    expect(queue).toBeGreaterThan(-1)
    expect(once).toBeGreaterThan(-1)
    expect(stated).toBeLessThan(queue)
    expect(stated).toBeLessThan(once)
  })
})

describe('heldLines', () => {
  const held = { headSha: 'abcdef0123456', ticketId: 'T-1' }
  const run = { runId: 'pass-1' }
  const signoff: WaitReason = {
    _tag: 'SignoffRequired',
    run,
    step: 'proposed',
    action: 'human',
    question: 'merge it?',
  }
  const crashed: WaitReason = { _tag: 'AgentCrashed', run, step: 'implement', cause: 'crash', detail: 'it died' }
  const asked: WaitReason = {
    _tag: 'AgentQuestion',
    run,
    step: 'design',
    questions: [
      {
        id: 'q1',
        text: 'which base?',
        answers: [
          { id: 'a', text: 'main' },
          { id: 'b', text: 'dev' },
        ],
        recommended: 'a',
      },
    ],
  }
  const budget: WaitReason = { _tag: 'BudgetExhausted', run, cause: 'out-of-turns', detail: 'ran out' }

  it('says what is held, that nothing merged, and closes on approve where approval is offered — with no escape code', () => {
    const lines = heldLines('lingtai', 42, { ...held, summary: { wait: signoff } }, plain)
    expect(lines).toEqual([
      '● held at abcdef0 — T-1 is waiting on you',
      'nothing was merged.',
      'next: lingtai approve lingtai --issue 42',
    ])
    expect(lines.join('\n')).not.toContain(ESC)
  })

  it('never advertises approve for a crash with nothing standing: approval is refused there, so it closes on status', () => {
    const lines = heldLines('lingtai', 42, { ...held, summary: { wait: crashed } }, plain)
    expect(lines.at(-1)).toBe('next: lingtai status lingtai')
  })

  it('closes on approve for a crash that stands in for an approvable wait', () => {
    const standing: WaitReason = {
      ...crashed,
      standing: { waitId: 'w-1', reason: signoff },
    } as unknown as WaitReason
    const lines = heldLines('lingtai', 42, { ...held, summary: { wait: standing } }, plain)
    expect(lines.at(-1)).toBe('next: lingtai approve lingtai --issue 42')
  })

  it('closes on status for the sixth person ask, which the ticket records as AskLimit and offers no answer for', () => {
    const limited = limitedReason(asked, null, PERSON_ASKS)
    expect(limited._tag).toBe('AskLimit')
    const lines = heldLines('lingtai', 42, { ...held, summary: { wait: limited } }, plain)
    expect(lines.at(-1)).toBe('next: lingtai status lingtai')
  })

  it('closes on answer for a wait that asked questions', () => {
    const lines = heldLines('lingtai', 42, { ...held, summary: { wait: asked } }, plain)
    expect(lines.at(-1)).toBe('next: lingtai answer lingtai --issue 42')
  })

  it('closes on status for an exhausted budget, and when no wait came back', () => {
    expect(heldLines('lingtai', 42, { ...held, summary: { wait: budget } }, plain).at(-1)).toBe(
      'next: lingtai status lingtai',
    )
    expect(heldLines('lingtai', 42, held, plain).at(-1)).toBe('next: lingtai status lingtai')
  })
})
