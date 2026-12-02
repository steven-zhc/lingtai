import { isDeepStrictEqual } from 'node:util'

import type { ToAppend } from '@lingtai/domain'
import type { EventStore } from '@lingtai/event-store'
import { Effect } from 'effect'

/**
 * **An event asked of the log again lands once, however the first ask ended.**
 *
 * A refused append does not say it did not commit: the acknowledgement may be what was lost, and a commit may
 * still arrive after the refusal. So the first ask records the head it read (`firstHead`, kept for the event's
 * life, never moved forward), and a later ask looks past that head for the event before writing.
 *
 * **The look and the write are one read.** The write is made at the very length the look read, so an earlier
 * append that commits after the look makes this one a version conflict — refused, and looked for again on the
 * next ask — instead of a second copy landing beside it. A look that is followed by a write at a head read
 * afterwards is the race this exists to close.
 */
export const appendOnce = (
  store: Pick<EventStore, 'read' | 'append'>,
  stream: string,
  firstHead: WeakMap<object, number>,
  key: object,
  event: ToAppend,
): Effect.Effect<number> =>
  Effect.gen(function* () {
    const landed = yield* Effect.promise(() => store.read(stream))
    const before = firstHead.get(key)
    if (before !== undefined) {
      const same = landed
        .slice(before)
        .find((e) => e.type === event.type && e.actor === event.actor && isDeepStrictEqual(e.data, event.data))
      if (same !== undefined) return same.version
    }
    if (before === undefined) firstHead.set(key, landed.length)
    const written = yield* Effect.promise(() => store.append(stream, landed.length, [event]))
    // The version it landed at, which is what a `PassRouted` names (#931).
    return written.length > 0 ? written[written.length - 1]!.version : landed.length
  })
