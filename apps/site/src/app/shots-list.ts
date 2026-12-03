import { HOME_COPY } from '@/lib/home-copy'

/** The four pictures of the board, in the order the page shows them. */
export const SHOT_NAMES = ['board', 'task', 'landed', 'report'] as const

/** The four pictures with their English tab and caption; the caption is also each picture's `alt`. */
export const SHOTS = SHOT_NAMES.map((name) => ({ name, ...HOME_COPY.en.shots.items[name] }))
