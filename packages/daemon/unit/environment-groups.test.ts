/**
 * What `reconcile` makes of a recorded environment group (#1648): the parts that need no process.
 * The group killed and the claim released after it are `integration/reconcile-environments.test.ts`'s.
 */
import { parseGroup } from '@lingtai/conductor/environment-groups'
import { describe, expect, it } from 'vitest'

import { groupMembersOf } from '../src/reconcile.ts'

const PS = [
  '    1     1 /sbin/launchd',
  '  500   500 sh -c sleep 300',
  '  501   500 sleep 300',
  '  900   900 node /x/lingtai/cli.ts',
].join('\n')

describe('groupMembersOf', () => {
  it('names the leader and says the group has members', () => {
    expect(groupMembersOf(PS, 500)).toEqual({ leader: 'sh -c sleep 300', any: true })
  })
  it('a group whose leader is gone but whose members are not is still a group', () => {
    expect(groupMembersOf('  501   500 sleep 300', 500)).toEqual({ leader: null, any: true })
  })
  it('a group nothing is in is not one', () => {
    expect(groupMembersOf(PS, 777)).toEqual({ leader: null, any: false })
  })
  it('does not take a process for a group because the pid matches the group id of another', () => {
    expect(groupMembersOf(PS, 900).leader).toBe('node /x/lingtai/cli.ts')
    expect(groupMembersOf(PS, 501)).toEqual({ leader: null, any: false })
  })
})

describe('parseGroup', () => {
  const good = { host: 'h', owner: 7, pgid: 500, step: 'start', command: 'sh -c x', tmp: '/tmp/lingtai-env-a' }
  it('reads what recordGroup writes', () => {
    expect(parseGroup(JSON.stringify(good))).toEqual(good)
  })
  it('refuses a record that is not one, and a group id that could name this process or every process', () => {
    expect(parseGroup('not json')).toBeNull()
    expect(parseGroup(JSON.stringify({ ...good, pgid: 'x' }))).toBeNull()
    expect(parseGroup(JSON.stringify({ ...good, pgid: 1 }))).toBeNull()
    expect(parseGroup(JSON.stringify({ ...good, pgid: 0 }))).toBeNull()
    expect(parseGroup(JSON.stringify({ ...good, pgid: -5 }))).toBeNull()
    expect(parseGroup(JSON.stringify({ ...good, command: 3 }))).toBeNull()
  })
})
