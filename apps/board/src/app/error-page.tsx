/**
 * The one error page (#1573, the-board-style.md § Error pages): icon, label, title, one line of explanation, a
 * secondary and a primary button, and a folded panel with the longer help and, last, one line of facts.
 *
 * It imports React and nothing else, so `not-found.tsx` (a server file) and `error.tsx` (a client file) both render
 * it. The buttons come in as props: what they do is the boundary's, and the copy buttons and the retry timer need a
 * client component this one is not.
 */
import type { ReactNode } from 'react'

export type ErrorCase = 404 | 500 | 503

const LABEL: Record<ErrorCase, string> = {
  404: 'not found · 404',
  500: 'error · 500',
  503: 'unavailable · 503',
}

function Glyph({ kind }: { kind: ErrorCase }) {
  return kind === 404 ? (
    <svg
      width="30"
      height="30"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5 21 21" />
    </svg>
  ) : (
    <svg
      width="30"
      height="30"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3.5 22 20.5H2L12 3.5Z" />
      <path d="M12 10v5M12 17.8v.2" />
    </svg>
  )
}

export function ErrorPage({
  kind,
  title,
  explanation,
  primary,
  secondary,
  help,
  facts,
}: {
  kind: ErrorCase
  title: string
  explanation: ReactNode
  /** The one primary button, already built. */
  primary: ReactNode
  /** The one secondary button, already built. */
  secondary: ReactNode
  /** The longer help, inside the folded panel. */
  help: ReactNode
  /** The 10px mono line of technical facts, last in the panel. */
  facts: ReactNode
}) {
  return (
    <main className="errpage" data-error={kind}>
      <div className={kind === 404 ? 'erricon' : 'erricon fail'} aria-hidden="true">
        <Glyph kind={kind} />
      </div>
      <p className={kind === 404 ? 'errlabel' : 'errlabel fail'}>{LABEL[kind]}</p>
      <p className="errtitle" role="heading" aria-level={1}>
        {title}
      </p>
      <p className="errwhy">{explanation}</p>
      <div className="btnrow errbtns">
        {secondary}
        {primary}
      </div>
      <details className="errdetails">
        <summary>Why, and what else you can do</summary>
        <div className="errhelp">{help}</div>
        <p className="errfacts">{facts}</p>
      </details>
    </main>
  )
}
