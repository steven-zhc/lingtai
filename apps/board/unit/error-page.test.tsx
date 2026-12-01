/** The one error page (#1573): its parts, and the details panel folded until asked. */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { ErrorPage } from '../src/app/error-page.tsx'

const html = (kind: 404 | 500 | 503) =>
  renderToStaticMarkup(
    <ErrorPage
      kind={kind}
      title="A title"
      explanation="One line."
      secondary={<button className="btn">Second</button>}
      primary={<button className="btn pri">First</button>}
      help={<p>Longer help.</p>}
      facts="the facts"
    />,
  )

describe('ErrorPage', () => {
  it('draws the icon, label, title, explanation, two buttons and the facts last', () => {
    const out = html(404)
    for (const part of [
      'erricon',
      'not found · 404',
      'role="heading" aria-level="1">A title</p>',
      'One line.',
      'Second',
      'First',
    ])
      expect(out).toContain(part)
    expect(out.indexOf('Longer help.')).toBeLessThan(out.indexOf('the facts'))
    expect(out.match(/class="btn pri"/g)).toHaveLength(1)
  })

  it('folds the details panel by default', () => {
    const out = html(500)
    expect(out).toContain('<details class="errdetails"><summary>Why, and what else you can do</summary>')
    expect(out).not.toMatch(/<details[^>]* open/)
  })

  it('labels each case, with the failure colour only on 500 and 503', () => {
    expect(html(500)).toContain('error · 500')
    expect(html(503)).toContain('unavailable · 503')
    expect(html(503)).toContain('erricon fail')
    expect(html(404)).not.toContain('fail')
  })
})
