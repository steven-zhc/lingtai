/**
 * The shape of a servable acceptance file, in one place so the board's route and the PR's link cannot drift apart
 * (#1650, #1676). Pure: the route guards with these, and `verifyFileHref` builds the route's path from a path on disk.
 */

/** How long a run's acceptance results are kept (0132 §10); the daemon's sweep and the task page's *kept until* read this. */
export const VERIFY_KEEP_MS = 30 * 24 * 60 * 60 * 1000

/** `attemptStream`'s `pass-{uuid}`. */
export const VERIFY_RUN_ID = /^pass-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** `claimDir`'s `<round>-<k>`; it also keeps `verify/groups/` out of reach. */
export const VERIFY_ROUND = /^\d+-\d+$/
/** A file Allure wrote: `<uuid>-attachment.png`, `<uuid>-attachment.zip`, `<uuid>-result.json`. */
export const VERIFY_NAME = /^[A-Za-z0-9_-]+\.(png|zip|json)$/

/**
 * The board route's path for a file under a run's `verify/<round>/allure-results/`, or null where the path is not
 * one (it prints as a path then: the route would refuse it anyway).
 */
export function verifyFileHref(path: string): string | null {
  const parts = path.split('/')
  if (parts.length < 7) return null
  const [runs, project, runId, verify, round, results, name] = parts.slice(-7)
  if (runs !== 'runs' || project === '' || verify !== 'verify' || results !== 'allure-results') return null
  if (!VERIFY_RUN_ID.test(runId!) || !VERIFY_ROUND.test(round!) || !VERIFY_NAME.test(name!)) return null
  return `/api/verify/${runId}/${round}/${name}`
}

/**
 * Whether a host named in `board.host` can be reached from another machine: not unset, wildcard or loopback. A link
 * on a code host to the conducting machine's own loopback is a dead link, so none is emitted for one.
 */
export function hostIsReachable(host: string): boolean {
  let h = host.trim().toLowerCase()
  if (h === '') return false
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1)
  if (h === 'localhost' || h.endsWith('.localhost')) return false
  if (h.includes(':')) {
    try {
      h = new URL(`http://[${h}]/`).hostname.slice(1, -1)
    } catch {
      return false
    }
    if (h === '::' || h === '::1') return false
    if (h.startsWith('::ffff:')) {
      const tail = h.slice('::ffff:'.length)
      // The URL parser writes an IPv4-mapped address as two hex groups: `7f00:1` is 127.0.0.1, `0:0` is 0.0.0.0.
      const groups = tail.split(':')
      if (groups.length === 2) {
        const hi = parseInt(groups[0]!, 16)
        return !(hi >> 8 === 127 || (hi === 0 && parseInt(groups[1]!, 16) === 0))
      }
      return !(tail.startsWith('127.') || tail === '0.0.0.0')
    }
    return true
  }
  return h !== '0.0.0.0' && !h.startsWith('127.')
}
