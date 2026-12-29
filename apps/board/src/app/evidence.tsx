'use client'

/**
 * Everything you need to decide, on the card.
 *
 * The rule this is built against: **if you have to open GitHub to decide,
 * nothing changed.** The old review queue did not stall because the decisions
 * were hard; it stalled because making one meant leaving the tool, and the cost
 * of leaving is what 45-items-growing-at-14-a-day measures.
 *
 * So a build failure shows its log tail, a review failure shows its findings
 * *with the failure scenarios* — the scenario is the finding, the claim alone
 * is an opinion — and a `watch` hold shows the files it matched. All collapsed
 * by default, because a card that is three screens tall is its own kind of
 * unreadable.
 *
 * The diff is deliberately not syntax-highlighted by language. It is
 * highlighted structurally — added, removed, hunk header, file header — which
 * is what a reviewer reads a diff *for*. Language highlighting means shipping a
 * grammar bundle into a local operator console, and the value of that against
 * its weight has not been argued for. Said plainly rather than quietly skipped.
 */
import Link from 'next/link'
import { useState, useTransition } from 'react'

import { type AcceptanceView, acceptanceLine, distinctSha7 } from '@/lib/acceptance-view'
import type { DiffFile } from '@/lib/diff'
import { type FixRoundHead, fixRoundsLine } from '@/lib/fix-rounds'
import type { AttemptProgress } from '@/lib/progress'

import { AcceptanceBlock } from './acceptance-block.tsx'
import { loadDiff } from './actions.ts'

export interface StepEvidence {
  step: string
  state: string
  stale: boolean
  /** The commit the verdict is about, null where unknown. */
  onSha?: string | null
  evidence: string | null
  findings: {
    file: string
    line: number | null
    claim: string
    failureScenario: string
    severity: string
  }[]
}

function Findings({ findings }: { findings: StepEvidence['findings'] }) {
  return (
    <ul className="findings">
      {findings.map((f, i) => (
        <li key={`${f.file}:${f.line}:${i}`}>
          <span className={`pill ${f.severity === 'minor' ? '' : 'fail'}`}>{f.severity}</span>{' '}
          <span className="fpath">
            {f.file}
            {f.line === null ? '' : `:${f.line}`}
          </span>
          <p className="claim">{f.claim}</p>
          {/* The half that makes it a finding. Without it this is an opinion,
              and the gate drops those before they ever reach here. */}
          <p className="scenario">{f.failureScenario}</p>
        </li>
      ))}
    </ul>
  )
}

function DiffView({ files, truncated }: { files: DiffFile[]; truncated: boolean }) {
  return (
    <div className="diffview">
      {truncated ? <p className="note">Showing the first {files.length} files. The rest are not rendered.</p> : null}
      {files.map((file) => (
        <details key={file.path} className="dfile">
          <summary>
            <span className="fpath">{file.path}</span>
            <span className="dcount">
              <span className="add">+{file.added}</span> <span className="del">−{file.removed}</span>
            </span>
          </summary>
          {/* Scrolls inside itself. A long line in a diff must never make the
              board scroll sideways — the columns are the navigation. */}
          <pre className="dbody">
            {file.lines.map((line, i) => (
              <span key={i} className={`dl ${lineClass(line)}`}>
                {line || ' '}
                {'\n'}
              </span>
            ))}
          </pre>
        </details>
      ))}
    </div>
  )
}

function lineClass(line: string): string {
  if (line.startsWith('@@')) return 'hunk'
  if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('index ')) return 'meta'
  if (line.startsWith('+')) return 'add'
  if (line.startsWith('-')) return 'del'
  return ''
}

/** The states that have a sentence a reader needs, whether or not the step has evidence of its own. */
const SAYS = new Set(['failed', 'did-not-finish', 'asked', 'never-ran', 'waived'])

/** The last non-empty line: a build's evidence is a log tail, and its end is the failure. */
function lastLine(text: string): string {
  const lines = text.split('\n').filter((l) => l.trim() !== '')
  return lines[lines.length - 1] ?? ''
}

const SEVERITY_ORDER = ['blocking', 'major', 'minor']

/**
 * What a step's verdicts say together. A verdict is keyed `step:action` (`review:review`, `proposed:conductor:judge`), so a step may hold several.
 *
 * **Fresh verdicts speak for the step.** Each action keeps one verdict for the
 * whole attempt, and an action the latest round did not reach keeps an earlier
 * round's. So where any verdict is about the current head, only those are the
 * step's `state`, `evidence`, `findings` and one line; the others are `earlier`,
 * drawn beneath and labelled. Only when every verdict is stale is the step stale.
 */
interface StepSays {
  state: string
  stale: boolean
  /** The distinct commits the stale verdicts are about, oldest first: what *about an earlier commit* names. */
  staleOn: string[]
  evidence: string | null
  /** The evidence the one line is cut from: a refusing action's before a passing one's. */
  said: string | null
  findings: StepEvidence['findings']
  earlier: StepEvidence[]
}

const commitsSaid = (shas: readonly string[]): string => (shas.length === 0 ? '' : `, ${shas.join(', then ')}`)

const stepOf = (verdictName: string): string => verdictName.split(':')[0] ?? verdictName

function saysOf(verdicts: readonly StepEvidence[]): Map<string, StepSays> {
  const groups = new Map<string, StepEvidence[]>()
  for (const v of verdicts) {
    const name = stepOf(v.step)
    groups.set(name, [...(groups.get(name) ?? []), v])
  }
  const out = new Map<string, StepSays>()
  for (const [name, group] of groups) {
    const fresh = group.filter((v) => !v.stale)
    const used = fresh.length > 0 ? fresh : group
    const withEvidence = used.filter((v) => v.evidence)
    const refusing = withEvidence.filter((v) => v.state !== 'passed')
    out.set(name, {
      state: used[used.length - 1]?.state ?? '',
      stale: fresh.length === 0,
      staleOn: distinctSha7(used.filter((v) => v.stale).map((v) => v.onSha)),
      evidence: withEvidence.map((v) => v.evidence).join('\n') || null,
      said: (refusing.length > 0 ? refusing : withEvidence).at(-1)?.evidence ?? null,
      findings: used.flatMap((v) => v.findings),
      earlier: fresh.length > 0 ? group.filter((v) => v.stale) : [],
    })
  }
  return out
}

function oneLine(g: StepSays | undefined, state: string): string {
  const earlier = g?.stale ? ` · about an earlier commit${commitsSaid(g.staleOn)}` : ''
  if (g !== undefined && g.findings.length > 0) {
    const worst = [...g.findings].sort(
      (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
    )[0]
    return `${g.findings.length} finding${g.findings.length === 1 ? '' : 's'}${worst ? `, worst ${worst.severity}` : ''}${earlier}`
  }
  if (g?.said) return `${lastLine(g.said)}${earlier}`
  return state
}

/**
 * Which steps get a row, and which passed with nothing to say, in pass order
 * (#1655). `skipped` and `pending` are the rail's to say.
 */
export function silentSteps(
  verdicts: readonly StepEvidence[],
  progress: AttemptProgress | null,
): { rows: string[]; silent: string[] } {
  const by = saysOf(verdicts)
  const rows: string[] = []
  const silent: string[] = []
  const names = progress === null ? [...by.keys()] : progress.steps.map((p) => p.step as string)
  for (const name of names) {
    const g = by.get(name)
    const st = progress?.steps.find((p) => p.step === name)?.state ?? g?.state ?? ''
    const earlierSays = g?.earlier.some((v) => v.evidence || v.findings.length > 0) ?? false
    if ((g !== undefined && (g.evidence || g.findings.length > 0)) || earlierSays || SAYS.has(st)) rows.push(name)
    else if (st === 'passed') silent.push(name)
  }
  return { rows, silent }
}

/**
 * One row per step that has something to say — its name, one line, its actions
 * as chips — the refusing step open and the rest closed (#1655, 0118 §2).
 * `open` names that step; at most one row carries it.
 */
export function StepRows({
  verdicts,
  progress,
  open = null,
  acceptance = null,
  acceptanceProblem = null,
  useCasesHref = null,
  fixRounds = [],
  blocked = [],
}: {
  verdicts: readonly StepEvidence[]
  progress: AttemptProgress | null
  open?: string | null
  acceptance?: AcceptanceView | null
  acceptanceProblem?: string | null
  /** The ticket's Use cases view, which the build row's summary links to (#1961). */
  useCasesHref?: string | null
  /** What each fix round left, drawn as one facts line under the implement row's summary. */
  fixRounds?: readonly FixRoundHead[]
  /** The lines a judge read as the tooling's: said under the build row, with a link where the fault is Lingtai's (#1991). */
  blocked?: readonly { words: string; link: string | null }[]
}) {
  const found = silentSteps(verdicts, progress)
  let { rows, silent } = found
  // The acceptance results are about the commit on disk, so the build row exists whenever they do, even where the
  // verdict it would hang on is the previous commit's (a fix round's build is still running).
  const owed = acceptance !== null || acceptanceProblem !== null
  if (owed && !rows.includes('build') && (progress?.steps.some((p) => p.step === 'build') ?? false)) {
    const order = progress?.steps.map((p) => p.step as string) ?? []
    rows = [...rows, 'build'].sort((a, b) => order.indexOf(a) - order.indexOf(b))
    silent = silent.filter((x) => x !== 'build')
  }
  const by = saysOf(verdicts)
  return (
    <div className="steprows">
      {rows.map((name) => {
        const g = by.get(name)
        const p = progress?.steps.find((x) => x.step === name)
        const state = p?.state ?? g?.state ?? ''
        const chips = progress === null || progress.planKnown === false ? [] : (p?.actions ?? [])
        const tone = state === 'passed' ? 'pass' : state === 'failed' ? 'fail' : 'hold'
        return (
          <details key={name} className="srow" open={open === name}>
            <summary>
              <span className={`n ${tone}`}>{name}</span>
              <span className="said1">
                {name === 'build' && acceptance != null && !acceptance.gone
                  ? `${acceptanceLine(acceptance)} · ${oneLine(g, state)}`
                  : oneLine(g, state)}
              </span>
              {chips.length === 0 ? null : (
                <span className="chips2">
                  {chips.map((c) => (
                    <span key={c.name} className={`c2${c.state === 'failed' ? ' fail' : ''}`}>
                      {c.name}
                    </span>
                  ))}
                </span>
              )}
            </summary>
            {name === 'implement' && fixRoundsLine(fixRounds) !== null ? (
              <p className="facts">{fixRoundsLine(fixRounds)}</p>
            ) : null}
            {g !== undefined && g.findings.length > 0 ? <Findings findings={g.findings} /> : null}
            {/* The way into the backlog (#137), and here rather than on the bar:
                a minor is a batch a person works when they choose to. So it is
                offered where a minor is read — on a gate that passed with one. */}
            {g !== undefined && g.state === 'passed' && g.findings.some((f) => f.severity === 'minor') ? (
              <p className="note">
                A passing step&apos;s minors wait in the <Link href="/backlog">backlog</Link>, to be opened as an issue
                or declined.
              </p>
            ) : null}
            {/* The log tail for a build, the matched files for a `watch` hold, the
                question for a human gate. Whatever the gate had to say. */}
            {name === 'build' ? (
              <AcceptanceBlock view={acceptance} problem={acceptanceProblem} useCasesHref={useCasesHref} />
            ) : null}
            {name === 'build' && blocked.length > 0 ? (
              <ul className="blocked">
                {blocked.map((b, i) => (
                  <li key={i}>
                    {b.words}
                    {b.link === null ? null : (
                      <>
                        {' '}
                        <a href={b.link} target="_blank" rel="noreferrer">
                          Report it to Lingtai
                        </a>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
            {g?.evidence ? <pre className="gevidence">{g.evidence}</pre> : null}
            {/* What the actions the latest round did not reach said last time, kept
                apart so it is never read as the step's present state. */}
            {g?.earlier.map((v) =>
              v.evidence || v.findings.length > 0 ? (
                <div key={v.step} className="note">
                  {v.step}, about an earlier commit{commitsSaid(distinctSha7([v.onSha]))}:
                  {v.findings.length > 0 ? <Findings findings={v.findings} /> : null}
                  {v.evidence ? <pre className="gevidence">{v.evidence}</pre> : null}
                </div>
              ) : null,
            )}
          </details>
        )
      })}
      {silent.length === 0 ? null : <p className="silent">{silent.join(', ')} passed with nothing to say</p>}
    </div>
  )
}

/**
 * One attempt's diff, behind its button — split out of `Evidence` for the
 * Diff tab (#417). `baseSha` and `headSha` are both required: offer this only
 * where the run actually proposed something, which is the caller's to know.
 */
export function RunDiff({ project, baseSha, headSha }: { project: string; baseSha: string; headSha: string }) {
  const [diff, setDiff] = useState<{ files: DiffFile[]; truncated: boolean } | null>(null)
  const [diffError, setDiffError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  if (diff) return <DiffView files={diff.files} truncated={diff.truncated} />

  return (
    <div>
      <button
        className="btn sm"
        onClick={() =>
          startTransition(async () => {
            const result = await loadDiff({ project, baseSha, headSha })
            if (result.ok) setDiff({ files: result.files, truncated: result.truncated })
            else setDiffError(result.detail)
          })
        }
      >
        Show the diff
      </button>
      {diffError ? <p className="refusal">{diffError}</p> : null}
    </div>
  )
}
