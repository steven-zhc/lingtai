'use client'

import { Children, isValidElement, type ReactNode, useId } from 'react'

/** The default tabs, in the order `document.tsx`'s SHELLS matches their labels. */
const SHELLS: readonly Tab[] = [
  { name: 'zsh', value: 'zsh' },
  { name: 'bash', value: 'bash' },
  { name: 'fish', value: 'fish' },
]

type Tab = { name: string; value: string }

/** Tabs over a page's variants: one panel per child, in order. Shells by
 * default; the tutorial passes its two ways through a step. */
export function ShellTabs({
  children,
  tabs = SHELLS,
  legend = 'Choose your shell',
}: {
  children: ReactNode
  tabs?: readonly Tab[]
  legend?: string
}) {
  const id = useId()
  const examples = Children.toArray(children).filter(isValidElement)

  // Native radios keep the static export usable before (or without) hydration.
  return (
    <form className="shell-tabs">
      <fieldset className="shell-tab-list">
        <legend className="visually-hidden">{legend}</legend>
        {tabs.map((shell, index) => (
          <label key={shell.value}>
            <input type="radio" name={`${id}-shell`} value={shell.value} defaultChecked={index === 0} />
            <span>{shell.name}</span>
          </label>
        ))}
      </fieldset>
      {tabs.map((shell, index) => (
        <div key={shell.value} className="shell-panel" data-shell={shell.value}>
          {examples[index]}
        </div>
      ))}
    </form>
  )
}
