/** Where a reader's example-project choice is kept. */
export const PROJECT_KEY = 'lingtai.project'

/** The two example projects, in tab order; the first is the default. */
export const PROJECTS = ['express', 'django'] as const

const SET = `d.dataset.js='';d.dataset.project=v`
const READ = `var v=null;try{v=localStorage.getItem('${PROJECT_KEY}')}catch(e){}if(v!=='express'&&v!=='django')v='express'`

/**
 * Inlined in the body just before a page's project block, so the choice is on
 * `<html>` before the block's first frame and CSS shows the chosen part by that
 * attribute — an effect after paint would flash Express first. A page with no
 * block carries no script and reads nothing. A stored value that names no tab is
 * not trusted (and not erased); with storage unreadable the reader is on
 * Express. It also listens for a click on a project radio, so the tabs switch
 * before (or without) hydration; that click is the reader's own write. The
 * listener is in the capture phase: React's root capture handler may stop a
 * click it cannot yet hydrate for, and a bubbling listener would never see it.
 */
export const PROJECT_SCRIPT = `(function(){var d=document.documentElement;if('js' in d.dataset)return;${READ};${SET};document.addEventListener('click',function(e){var t=e.target;if(t&&t.matches&&t.matches('.project-tabs input[type=radio]')&&(t.value==='express'||t.value==='django')){d.dataset.project=t.value;try{localStorage.setItem('${PROJECT_KEY}',t.value)}catch(x){}}},true)})()`

/** The same read for a block reached by client-side navigation, where an inline
 * script never runs; it too runs only for a page that has a block. */
export function adoptProject() {
  const d = document.documentElement
  if ('js' in d.dataset) return
  let v: string | null = null
  try {
    v = localStorage.getItem(PROJECT_KEY)
  } catch {}
  d.dataset.js = ''
  d.dataset.project = v === 'django' ? 'django' : 'express'
}
