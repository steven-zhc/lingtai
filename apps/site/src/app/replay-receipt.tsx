'use client'

import { useEffect, useState } from 'react'

import { HOME_COPY, type HomeCopy } from '@/lib/home-copy'

import { DEMO_TICKET } from './demo-ticket'
import { Receipt, type ReceiptProps, type ReceiptStatus } from './receipt'

/**
 * The one receipt beside the replay.
 *
 * It renders only the side column. The scenes are server markup in `page.tsx`
 * (`.rp-scene[data-step]`); this finds them in an effect and shows the step in
 * view, so the page stays static and the server render is state 0 — a reader
 * without script sees an empty receipt, never a landed one that script empties.
 *
 * Every value is an illustration and says so. The stamp is shown at step 5
 * alone, the scene where the change merges.
 */

export interface ReceiptState {
  statusKind: ReceiptStatus
  status: string
  impl: string
  checks: string
  review: string
  main: string
  merged: string
  handled: string
  /** Cents, so "never decreases" is a comparison of numbers. */
  cents: number
  stamped: boolean
  hint: string
}

const DASH = '—'

export const STEPS = 5

type ReceiptCopy = HomeCopy['replay']['receipt']

/**
 * What each step is, apart from its words: the status kind, the cost so far and whether the stamp is on.
 * Every step is `running` or later: `--signal` means a person is being waited on now (site.css),
 * and no step is that. Nothing waits on a click: the change lands on its own in scene 5.
 */
const SHAPES: readonly {
  statusKind: ReceiptStatus
  impl: boolean
  checks: boolean
  review: boolean
  main: boolean
  landed: boolean
  cents: number
}[] = [
  { statusKind: 'queued', impl: false, checks: false, review: false, main: false, landed: false, cents: 0 },
  { statusKind: 'running', impl: true, checks: false, review: false, main: false, landed: false, cents: 14 },
  { statusKind: 'running', impl: true, checks: true, review: false, main: false, landed: false, cents: 23 },
  { statusKind: 'running', impl: true, checks: true, review: true, main: false, landed: false, cents: 38 },
  { statusKind: 'running', impl: true, checks: true, review: true, main: true, landed: false, cents: 39 },
  { statusKind: 'landed', impl: true, checks: true, review: true, main: true, landed: true, cents: 40 },
]

/** The six states of one dictionary, built once: a step asks for the same object every time it is read. */
const STATES = new WeakMap<ReceiptCopy, readonly ReceiptState[]>()

function statesOf(copy: ReceiptCopy): readonly ReceiptState[] {
  const known = STATES.get(copy)
  if (known) return known
  const v = copy.values
  const built = SHAPES.map((shape, at): ReceiptState => {
    const words = copy.steps[at]!
    return {
      statusKind: shape.statusKind,
      status: words.status,
      impl: shape.impl ? v.impl : DASH,
      checks: shape.checks ? v.fixed : DASH,
      review: shape.review ? v.fixed : DASH,
      main: shape.main ? v.combined : DASH,
      merged: shape.landed ? v.merged : DASH,
      handled: shape.landed ? v.handled : DASH,
      cents: shape.cents,
      stamped: shape.landed,
      hint: words.hint,
    }
  })
  STATES.set(copy, built)
  return built
}

/** The state at a step, in the dictionary's words; a step outside 0–5 is the nearest one. */
function stateAt(copy: ReceiptCopy, step: number): ReceiptState {
  return statesOf(copy)[Math.max(0, Math.min(STEPS, Math.trunc(step)))]!
}

/** The English receipt's state at a step. */
export const receiptAt = (step: number): ReceiptState => stateAt(HOME_COPY.en.replay.receipt, step)

export const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`

function propsAt(step: number, copy: ReceiptCopy): ReceiptProps {
  const s = stateAt(copy, step)
  const row = (key: string, value: string, n: number, muted = false) => ({
    key,
    value,
    href: `#s${n}`,
    step: n,
    muted: muted || value === DASH,
  })
  return {
    live: true,
    announce: true,
    current: step,
    label: copy.label,
    issue: copy.issue,
    title: DEMO_TICKET.title,
    status: { kind: s.statusKind, text: s.status },
    rows: [
      row(copy.rows.impl, s.impl, 1),
      row(copy.rows.checks, s.checks, 2),
      row(copy.rows.review, s.review, 3),
      row(copy.rows.main, s.main, 4),
      row(copy.rows.merged, s.merged, 5),
      row(copy.rows.handled, s.handled, 5),
    ],
    costLabel: copy.costLabel,
    cost: dollars(s.cents),
    stamp: { kind: 'landed', text: copy.stamp, shown: s.stamped },
    footnote: (
      <>
        <span className="tag ill">{copy.tag}</span> <span>{s.hint}</span>
      </>
    ),
  }
}

/** Pixels from the window's top: a scene's command crossing this line is that step reached. */
const READ_LINE = 340

export function ReplayReceipt({ copy }: { copy: ReceiptCopy }) {
  const [step, setStep] = useState(0)

  useEffect(() => {
    // A step is reached when its scene's command — the terminal or the approval
    // frame — has scrolled up to a fixed line, where a reader's eye is. A fixed
    // distance from the top rather than a share of the window: the middle of the
    // window advanced the receipt while the scene was still below what was being
    // read.
    const marks = Array.from(document.querySelectorAll<HTMLElement>('.rp-scene[data-step]'), (scene) => ({
      n: Number(scene.dataset.step),
      at: scene.querySelector<HTMLElement>('.term, .frame') ?? scene,
    }))
    let frame = 0
    const settle = () => {
      frame = 0
      let n = 0
      for (const m of marks) if (m.at.getBoundingClientRect().top <= READ_LINE) n = Math.max(n, m.n)
      setStep(n)
    }
    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(settle)
    }
    settle()
    addEventListener('scroll', onScroll, { passive: true })
    addEventListener('resize', onScroll)
    return () => {
      removeEventListener('scroll', onScroll)
      removeEventListener('resize', onScroll)
      if (frame !== 0) cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <aside className="tale-side" id="rp-side" aria-label={copy.aside}>
      <Receipt {...propsAt(step, copy)} />
    </aside>
  )
}
