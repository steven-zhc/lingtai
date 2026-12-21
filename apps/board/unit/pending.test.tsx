import type { ProjectFilter } from '@lingtai/conductor/filter'
import { emptyProject, type ProjectState } from '@lingtai/domain'
import { renderToStaticMarkup } from 'react-dom/server'
/**
 * A repository that is on its way in, on a board that still works (#163).
 *
 * The wizard ends with the recipe on this machine, and `Recheck` registers it
 * later (#182). In between, the project is on the log and is not registered —
 * and the Queued
 * column's whole job is to ask GitHub, under a recipe, what a project is
 * offering. Asked about this one it would refuse, and a refusal there is not
 * quiet: `#76` made it a red line naming the project, precisely so a broken
 * recipe could not be mistaken for a repository with nothing to do.
 *
 * So the two halves below are the two things the ticket says must not break.
 * The first is about who gets asked, which is a reducer and is where the failure
 * would actually be. The second is about what a reader sees, which is the
 * markup, for the reason `#101` established — the reducer alone could not have
 * caught it.
 */
import { describe, expect, it } from 'vitest'

import { Pending } from '../src/app/pending.tsx'
import { queueFilters, splitRegister } from '../src/lib/board.ts'

/** A project the wizard recorded and `Recheck` has not registered. */
const ARRIVING: ProjectState = {
  ...emptyProject,
  project: 'esctest-arriving',
  owner: 'steven-zhc',
  base: 'develop',
  version: 1,
  lastSeq: 1n,
}

/** And one `lingtai add` finished — the difference is the hash, and only the hash. */
const LIVE: ProjectState = {
  ...ARRIVING,
  project: 'esctest-live',
  base: 'main',
  configHash: 'h',
  fromSha: 's',
}

describe('the register, split', () => {
  it('puts a project with no recipe on the pending side, with what Recheck needs', () => {
    const { registered, pending } = splitRegister([LIVE, ARRIVING])

    expect(registered.map((p) => p.project)).toEqual(['esctest-live'])
    expect(pending).toEqual([{ project: 'esctest-arriving', owner: 'steven-zhc', base: 'develop' }])
  })

  it('puts a removed project in neither half, and leaves no remainder (#1930)', () => {
    const removed: ProjectState = {
      ...LIVE,
      project: 'esctest-gone',
      removed: { by: 'human:me', archive: 'removed/esctest-gone', seq: 9n, at: new Date('2026-12-01T10:00:00Z') },
    }
    const pendingRemoved: ProjectState = { ...ARRIVING, project: 'esctest-gone-2', removed: removed.removed }
    const { registered, pending } = splitRegister([LIVE, ARRIVING, removed, pendingRemoved])

    expect(registered.map((p) => p.project)).toEqual(['esctest-live'])
    expect(pending.map((p) => p.project)).toEqual(['esctest-arriving'])
  })

  /**
   * The one that matters. `projectFilter` answers `unreadable`, and
   * `queueFilters` turns that into a `problem`, which is a red line in the
   * Queued column naming the project. A pending repository put through here
   * would redden the board every render until somebody pressed Recheck.
   */
  it('asks GitHub about the live project and nothing at all about the pending one', async () => {
    const asked: string[] = []
    const filterFor = async (state: ProjectState): Promise<ProjectFilter> => {
      asked.push(state.project as string)
      return { project: state.project as string, ok: false, problem: 'asked' }
    }

    const { registered, pending } = splitRegister([LIVE, ARRIVING])
    const queued = await queueFilters(registered, filterFor)

    expect(asked).toEqual(['esctest-live'])
    expect(queued.problems.map((p) => p.project)).toEqual(['esctest-live'])
    // And it is still on the board — withheld from the column, not dropped.
    expect(pending.map((p) => p.project)).toEqual(['esctest-arriving'])
  })
})

describe('the pending card', () => {
  const html = () => renderToStaticMarkup(<Pending projects={splitRegister([ARRIVING]).pending} />)

  it('names the repository, says it is pending, and offers Recheck', () => {
    const out = html()

    expect(out).toContain('steven-zhc/')
    expect(out).toContain('esctest-arriving')
    expect(out).toContain('pending')
    expect(out).toContain('Recheck')
  })

  /**
   * What `Recheck` checks, since #182 — and never a cause. The wizard only
   * records a repository the App is installed on, so *waiting for the App to be
   * installed* would be false on every card; nor is there a pull request.
   */
  it('says what Recheck checks, and neither waits for an install nor for anything to merge', () => {
    const out = html()

    expect(out).toContain('installation and permissions')
    expect(out).not.toMatch(/to be installed|waiting for|pull request|merge/i)
  })

  /**
   * The button reads a file, and which file is the whole of what it does — the
   * machine's since #180, never one in the repository. A card that did not say
   * so would be a control nobody could tell had been pointed at the wrong place.
   */
  it('says which file on this machine it reads, and for which branch', () => {
    const out = html()

    expect(out).toContain('~/.lingtai/esctest-arriving/recipe.yml')
    expect(out).not.toContain('.lingtai/config.yaml')
    expect(out).toContain('develop')
  })

  /** Nothing pending is the ordinary case, and it must cost the board no room. */
  it('draws nothing at all when nothing is on its way in', () => {
    expect(renderToStaticMarkup(<Pending projects={[]} />)).toBe('')
  })
})
