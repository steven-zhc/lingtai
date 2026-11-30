/**
 * #1546: a `judge:` at `proposed` reaches the attempt reducer by way of `StepsResolved`'s own `recipe`,
 * which is written by `canonicalRecipe`. If that canonical form dropped `judge` or `when`, the board
 * would read no judge names and every judge would stay `never-ran` — and a board test that builds its
 * own `recipe` would pass anyway, so this one goes through the real writer.
 */
import { reduceAttemptEvent, emptyAttempt, type Envelope } from '@lingtai/domain'
import { RECIPE_PATH, resolveRecipe } from '@lingtai/recipe'
import { describe, expect, it } from 'vitest'

import { stepsResolved } from '../src/steps-resolved.ts'

const SOURCE = `
version: 2
branch:
  main: main
source:
  kinds: [bug]
env:
  required: []
  allow: []
  deny: []
  plantAt: .env.local
steps:
  proposed:
    - name: send findings back to the writer
      judge: claude-code
      when: findings
runtime:
  agent: claude-code
`

describe('the attempt reducer reads the judges off the recorded recipe', () => {
  it('keeps a declared judge by name and reason', async () => {
    const resolved = await resolveRecipe(
      async (path, ref) => (path === RECIPE_PATH && ref === 'main' ? SOURCE : null),
      'main',
    )
    const payload = JSON.parse(JSON.stringify(stepsResolved('pass-1', resolved)))
    const event = {
      seq: 1n,
      streamId: 'pass-1',
      version: 1,
      type: 'StepsResolved',
      schemaVer: 2,
      data: payload,
      actor: 'conductor',
      causation: null,
      at: new Date('2026-11-29T00:00:00Z'),
    } as Envelope

    const state = reduceAttemptEvent(emptyAttempt, event)
    expect(state.resolved?.judges).toEqual([
      { step: 'proposed', name: 'send findings back to the writer', when: 'findings' },
    ])
  })
})
