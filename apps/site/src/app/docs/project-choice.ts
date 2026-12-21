/** Where a reader's example-project choice is kept. */
export const PROJECT_KEY = 'lingtai.project'

/** The two example projects, in tab order; the first is the default. */
export const PROJECTS = ['express', 'django'] as const

/**
 * Inlined in `<head>` of every page, so the choice is on `<html>` before the
 * first frame and CSS shows the chosen part by that attribute — an effect after
 * paint would flash Express first. It reads and never writes; a stored value
 * that names no tab is not trusted (and not erased); with storage unreadable
 * the reader is on Express.
 */
export const PROJECT_SCRIPT = `(function(){var v=null;try{v=localStorage.getItem('${PROJECT_KEY}')}catch(e){}if(v!=='express'&&v!=='django')v='express';document.documentElement.dataset.js='';document.documentElement.dataset.project=v})()`
