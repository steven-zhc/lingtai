/**
 * The discussion-runtime read setup asks the discuss question by (#1616), answered without spawning a probe: a
 * test names which runtimes are usable, and nothing on the machine decides the card.
 */
import type { DiscussionAgent } from '@lingtai/recipe'
import type { DiscussOffers } from '@lingtai/setup'
import { Effect } from 'effect'

export const fakeDiscussAgents =
  (usable: readonly DiscussionAgent[] = ['claude-code'], reasons: readonly string[] = [], unreadable = false) =>
  (): Effect.Effect<DiscussOffers, unknown> =>
    Effect.succeed({ usable: [...usable], reasons: [...reasons], unreadable })
