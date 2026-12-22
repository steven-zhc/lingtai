'use client'

import { Children, isValidElement, type ReactNode, useId, useLayoutEffect, useRef } from 'react'

import { adoptProject, PROJECT_KEY, PROJECTS } from './project-choice'

/** The default tabs, in the order `document.tsx`'s SHELLS matches their labels. */
const SHELLS: readonly Tab[] = [
  { name: 'zsh', value: 'zsh' },
  { name: 'bash', value: 'bash' },
  { name: 'fish', value: 'fish' },
]

export type Tab = { name: string; value: string; detail?: string }

const isProject = (value: string | undefined): value is (typeof PROJECTS)[number] =>
  PROJECTS.some((project) => project === value)

/** Tabs over a page's variants: one panel per child, in order. Shells by
 * default; the tutorial passes its two ways through a step. With `project` the
 * tabs are the example projects: choosing one switches every such block on the
 * page and is kept for the next page and visit. */
export function ShellTabs({
  children,
  tabs = SHELLS,
  legend = 'Choose your shell',
  project = false,
  holds,
}: {
  children: ReactNode
  tabs?: readonly Tab[]
  legend?: string
  project?: boolean
  /** Small type at the tab row's right, for the project tabs. */
  holds?: string
}) {
  const id = useId()
  const form = useRef<HTMLFormElement>(null)
  const examples = Children.toArray(children).filter(isValidElement)

  // The block's inline script has put the stored choice on <html> and CSS
  // already draws it; on a client navigation, where no script runs, adoptProject
  // reads it here. Then the radios are brought in line with it.
  useLayoutEffect(() => {
    if (!project) return
    adoptProject()
    const chosen = document.documentElement.dataset.project
    if (isProject(chosen)) check(form.current, chosen)
  }, [project])

  const choose = (value: string) => {
    if (!project || !isProject(value)) return
    // Storage may be off: then nothing is remembered and the page still switches.
    try {
      localStorage.setItem(PROJECT_KEY, value)
    } catch {}
    document.documentElement.dataset.project = value
    for (const other of document.querySelectorAll<HTMLFormElement>('.project-tabs')) check(other, value)
  }

  // Native radios keep the static export usable before (or without) hydration.
  return (
    <form
      ref={form}
      className={project ? 'shell-tabs project-tabs' : 'shell-tabs'}
      onChange={(event) => event.target instanceof HTMLInputElement && choose(event.target.value)}
    >
      <fieldset className="shell-tab-list">
        <legend className="visually-hidden">{legend}</legend>
        {tabs.map((shell, index) => (
          <label key={shell.value}>
            <input type="radio" name={`${id}-shell`} value={shell.value} defaultChecked={index === 0} />
            <span>
              {shell.name}
              {shell.detail === undefined ? null : <small>{shell.detail}</small>}
            </span>
          </label>
        ))}
        {holds === undefined ? null : <span className="holds">{holds}</span>}
      </fieldset>
      {tabs.map((shell, index) => (
        <div key={shell.value} className={project ? 'pv' : 'shell-panel'} data-shell={shell.value} data-p={shell.value}>
          {examples[index]}
        </div>
      ))}
    </form>
  )
}

function check(form: HTMLFormElement | null, value: string) {
  for (const radio of form?.querySelectorAll<HTMLInputElement>('input[type="radio"]') ?? [])
    radio.checked = radio.value === value
}
