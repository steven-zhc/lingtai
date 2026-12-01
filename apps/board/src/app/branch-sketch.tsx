import type { OnBranchSketch } from '@/lib/task'

/**
 * `main` above, the personal branch below, and the tickets of the PR (or the draft) that holds this one as dots inside a
 * box (#1323). A server component with no animation; the tests read the labels and titles, never the coordinates.
 */
export function BranchSketch({ sketch }: { sketch: OnBranchSketch }) {
  const x = (i: number) => 150 + i * 70
  const text = `${sketch.label}${sketch.more === 0 ? '' : ` · + ${sketch.more} more`}`
  // The box is as wide as the label needs (the text starts at x=120, about 6.2 units a character at the drawn size),
  // as the dots need, and at least 250; the lines end at 632, so it never goes past that.
  const boxRight = Math.min(632, Math.max(250, x(sketch.dots.length - 1) + 40, 120 + text.length * 6.2 + 20))
  const onPr = sketch.pr !== null
  const personalY = onPr ? 200 : 120
  const dashed = sketch.box === 'draft'
  return (
    <svg
      className="obs-sketch"
      viewBox={`0 0 640 ${onPr ? 230 : 170}`}
      preserveAspectRatio="xMinYMin meet"
      role="img"
      aria-label={`${sketch.personal} branching from ${sketch.main}${sketch.pr === null ? '' : `; ${sketch.pr} between them`}${sketch.label === '' ? '' : `; ${sketch.label}`}`}
    >
      <text x="8" y="16" className="prp-svg-t">
        {sketch.main}
      </text>
      <line x1="8" y1="26" x2="632" y2="26" className="prp-line main" />
      {onPr ? (
        <>
          <path d="M40 26 C60 26 60 200 90 200" className="prp-line personal" />
          <path d="M58 160 C62 120 70 120 90 120" className="prp-line pr" />
          <line x1="90" y1="120" x2="632" y2="120" className="prp-line pr" />
          <text x="8" y="112" className="prp-svg-t">
            {sketch.pr}
          </text>
        </>
      ) : (
        <path d="M40 26 C60 26 60 120 90 120" className="prp-line personal" />
      )}
      <line x1="90" y1={personalY} x2="632" y2={personalY} className="prp-line personal" />
      <text x="8" y={personalY + 40} className="prp-svg-t">
        {sketch.personal}
      </text>
      {sketch.box === null ? null : (
        <>
          <rect
            x="110"
            y="84"
            width={boxRight - 110}
            height="68"
            rx="10"
            className={dashed ? 'obs-box draft' : 'obs-box'}
            strokeDasharray={dashed ? '5 4' : undefined}
          />
          <text x="120" y="100" className="prp-svg-t">
            {text}
          </text>
          {sketch.dots.map((d, i) => (
            <g key={d.ticket}>
              {d.this ? <circle cx={x(i)} cy="120" r="12" className="obs-ring" /> : null}
              <circle cx={x(i)} cy="120" r={d.this ? 8 : 6} className={d.fix ? 'prp-dot fix' : 'prp-dot'}>
                <title>{`#${d.ticket} ${d.title}${d.fix ? ' · pr-fix' : ''}`}</title>
              </circle>
              {d.this ? (
                <text x={x(i)} y="68" textAnchor="middle" className="prp-svg-t">
                  this ticket
                </text>
              ) : null}
            </g>
          ))}
        </>
      )}
    </svg>
  )
}
