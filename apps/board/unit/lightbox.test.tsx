import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { Lightbox, keyAction } from '../src/app/use-case-row'

const image = { href: '/a.png', caption: 'the step' }

describe('the overlay (#1981)', () => {
  it('draws the close button inside the image wrapper, outside the caption', () => {
    const html = renderToStaticMarkup(<Lightbox image={image} onClose={() => {}} />)
    const shot = html.slice(html.indexOf('class="shot"'), html.indexOf('<figcaption'))
    expect(shot).toContain('aria-label="close"')
    expect(shot).toContain('class="btn sm close"')
    expect(html).toMatch(/<\/div><figcaption>the step<\/figcaption>/)
  })

  it('closes from the backdrop and the button, and not from the figure', () => {
    const onClose = vi.fn()
    const root = Lightbox({ image, onClose }) as ReactElement<{ onClick: () => void; children: ReactNode }>
    const find = (n: ReactNode, type: string): ReactElement<any> | null => {
      if (!isValidElement(n)) return null
      const el = n as ReactElement<any>
      if (el.type === type) return el
      for (const c of [el.props.children].flat()) {
        const f = find(c, type)
        if (f) return f
      }
      return null
    }
    root.props.onClick()
    expect(onClose).toHaveBeenCalledTimes(1)
    const stop = vi.fn()
    find(root, 'figure')!.props.onClick({ stopPropagation: stop })
    expect(stop).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
    find(root, 'button')!.props.onClick()
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('maps Escape and the arrows', () => {
    expect(keyAction('Escape')).toBe('close')
    expect(keyAction('ArrowLeft')).toBe('prev')
    expect(keyAction('ArrowRight')).toBe('next')
    expect(keyAction('a')).toBeNull()
  })
})
