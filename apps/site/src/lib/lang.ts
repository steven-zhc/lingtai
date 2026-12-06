/**
 * The site's two languages and the words the chrome says in each.
 *
 * A static export cannot read a locale from a request, so the language is a
 * route: `/zh/…` is the Chinese twin of `/…`, and `lang` is passed down from the
 * route's own file to every component that says a word of its own. A component
 * never defaults it — a page that forgot would quietly be English.
 *
 * Only the site's words live here. A document's title, headings and body come
 * from `doc/` and are the document's own.
 */
export type Lang = 'en' | 'zh'

/** The `lang` attribute each language writes on `<html>`. */
export const HTML_LANG: Record<Lang, string> = { en: 'en', zh: 'zh-CN' }

/** What the switch writes to `localStorage`, and what `/` reads. */
export const LANG_KEY = 'lingtai.lang'

const en = {
  docs: 'Docs',
  github: 'GitHub',
  switchTo: '中文',
  switchLabel: 'Chinese version of this page',
  menu_fit: "Who it's for",
  menu_fit_note: 'Lingtai, or an agent on its own',
  menu_install: 'Install',
  menu_install_note: 'Five minutes, before the tutorial',
  menu_tutorial: 'Tutorial',
  menu_tutorial_note: 'One ticket, start to finish',
  menu_concepts: 'Concepts',
  menu_concepts_note: 'The steps of an attempt',
  menu_requirements: 'Requirements',
  menu_requirements_note: 'What it needs',
  menu_safety: 'What an agent can touch',
  menu_safety_note: 'Before you run it',
  menu_recipe: 'Recipe',
  menu_cli: 'CLI',
  menu_plugins: 'Plugins',
  menu_events: 'Events',
  menu_from_symphony: 'Coming from Symphony',
  footRunsBold: 'Lingtai runs on one machine of yours.',
  footRunsBefore:
    ' It keeps its state in a local SQLite file by default, alongside a clone of each repository it manages and the agent processes it starts. There is no hosted service and nothing to sign up for — install the CLI and run ',
  footRunsAfter: '.',
  footOpenBold: 'Built in the open.',
  footOpenBefore: ' Source, releases, and issues live on ',
  footOpenAfter: '.',
  documentation: 'Documentation',
  contents: 'Contents',
  chapters: 'Chapters',
  anchorLabel: 'Link to this section',
  renderedBefore: 'Rendered from ',
  renderedAfter:
    ' at build time. The file is the document; this page is a projection of it, and never a copy — which is why the fix for anything wrong on it is a pull request against that file.',
  docsTitle: 'Everything, rendered from the repository.',
  docsLedeBefore: 'Every page below is a file in ',
  docsLedeMid: ', read at build time. There is no second copy to fall behind — a document edited on ',
  docsLedeAfter: ' is the page the next build serves.',
  startTutorial: 'Start with the tutorial',
  architectureHeading: 'Architecture',
  architectureNote: 'Written as HTML, with its own diagrams, and served as itself rather than reformatted.',
  missingHeading: 'In the repository, not on this site',
  missingBefore:
    'What is published is an explicit list, because a projection that publishes whatever it finds in a directory eventually publishes something nobody meant to. The cost of that is what it leaves out silently — so it does not: these files are in ',
  missingAfter: ' and no section takes them.',
  onGithub: 'on GitHub',
  section_book_label: 'The book',
  section_book_note: 'Who it is for, then install, then the chapters, read in order.',
  section_reference_label: 'Reference',
  section_reference_note: 'Look a thing up: the commands, what Lingtai needs, and moving a project to 0.16.',
  section_more_label: 'More',
  section_more_note: 'Pages off the reading path.',
  section_plugins_label: 'Plugins',
  section_plugins_note:
    'One page per recipe key — what it does, which steps it may be declared at, and what a real one looks like. The parent page lists the twelve and is read off the closed set rather than kept by hand.',
  section_decisions_label: 'Decisions',
  section_decisions_note:
    'One decision per file, with its context and its consequences. Append-only in spirit — a decision that turns out wrong gets a superseding file, not an edit.',
  section_experiments_label: 'Experiments',
  section_experiments_note:
    'Things actually run against real data, with their results. A design claim backed by one of these is worth more than one backed by argument.',
  // The line a /zh/ page carries until it has a translation.
  notTranslated: 'This page is not translated yet; the English original follows.',
  englishOnly: 'This page is English only.',
  behind: 'The English original has changed since this translation was made; the English page governs.',
  englishPage: 'English page',
}

export type Dictionary = { [K in keyof typeof en]: string }

const zh: Dictionary = {
  docs: '文档',
  github: 'GitHub',
  switchTo: 'English',
  switchLabel: '本页的英文版',
  menu_fit: '适合谁',
  menu_fit_note: '用 Lingtai,还是直接用智能体',
  menu_install: '安装',
  menu_install_note: '五分钟，在教程之前',
  menu_tutorial: '教程',
  menu_tutorial_note: '一张工单，从头到尾',
  menu_concepts: '概念',
  menu_concepts_note: '一次尝试的各个步骤',
  menu_requirements: '环境要求',
  menu_requirements_note: '它需要什么',
  menu_safety: '智能体能碰什么',
  menu_safety_note: '运行之前先看',
  menu_recipe: '配方',
  menu_cli: '命令行',
  menu_plugins: '插件',
  menu_events: '事件',
  menu_from_symphony: '从 Symphony 迁移',
  footRunsBold: 'Lingtai 运行在你自己的一台机器上。',
  footRunsBefore:
    '默认把状态存在本地的 SQLite 文件里，旁边是它所管理的每个仓库的克隆，以及它启动的智能体进程。没有托管服务，也无需注册——安装命令行工具，然后运行 ',
  footRunsAfter: '。',
  footOpenBold: '公开构建。',
  footOpenBefore: '源码、发布版本和问题都在 ',
  footOpenAfter: ' 上。',
  documentation: '文档',
  contents: '目录',
  chapters: '章节',
  anchorLabel: '链接到本节',
  renderedBefore: '本页渲染自 ',
  renderedAfter:
    '，在构建时生成。文件才是文档，本页只是它的投影，绝不是副本——所以页面上有错，改法是针对那个文件提交拉取请求。',
  docsTitle: '一切内容，都渲染自仓库。',
  docsLedeBefore: '下面每一页都是 ',
  docsLedeMid: ' 里的一个文件，在构建时读取。没有第二份副本会落后——在 ',
  docsLedeAfter: ' 上修改过的文档，就是下一次构建发布的页面。',
  startTutorial: '从教程开始',
  architectureHeading: '架构',
  architectureNote: '以 HTML 写成，自带图示，原样提供，不做重排。',
  missingHeading: '在仓库里，但不在本站',
  missingBefore:
    '发布的内容是一份明确的清单，因为凡是目录里有什么就发布什么的投影，迟早会发布没人打算公开的东西。这样做的代价是悄悄漏掉的内容——所以不悄悄漏：这些文件在 ',
  missingAfter: ' 里，没有任何章节收录它们。',
  onGithub: '在 GitHub 上',
  section_book_label: '手册',
  section_book_note: '先看适合谁，再安装，然后按顺序读各章。',
  section_reference_label: '参考',
  section_reference_note: '查东西用：命令、Lingtai 需要什么，以及把项目迁到 0.16。',
  section_more_label: '更多',
  section_more_note: '不在阅读路径上的页面。',
  section_plugins_label: '插件',
  section_plugins_note:
    '每个配方键一页——它做什么、可以声明在哪些步骤、一个真实的例子长什么样。父页面列出十二个，由封闭集合读出，而非手工维护。',
  section_decisions_label: '决策',
  section_decisions_note: '每个决策一个文件，写明背景和后果。精神上只追加——错了的决策由新文件取代，而不是被修改。',
  section_experiments_label: '实验',
  section_experiments_note: '在真实数据上实际跑过的东西及其结果。有实验支撑的设计主张，比只靠论证的更有分量。',
  notTranslated: '本页尚未翻译，以下为英文原文。',
  englishOnly: '本页只有英文版。',
  behind: '英文原文在本译文之后有更新，以英文版为准。',
  englishPage: '英文页面',
}

export const DICTIONARIES: Record<Lang, Dictionary> = { en, zh }

export function t(lang: Lang): Dictionary {
  return DICTIONARIES[lang]
}

/** The dictionary key for a section's label or note. */
export function sectionWords(lang: Lang, id: string): { label: string; note: string } | null {
  const d = DICTIONARIES[lang] as Record<string, string>
  const label = d[`section_${id}_label`]
  const note = d[`section_${id}_note`]
  return label === undefined || note === undefined ? null : { label, note }
}

/** An English path as it is served in `lang`: `/zh` is added to `/` and to what is under `/docs/`; nothing else moves. */
export function localise(lang: Lang, href: string): string {
  if (lang === 'en') return href
  if (href === '/') return '/zh/'
  if (href === '/docs/' || href.startsWith('/docs/')) return `/zh${href}`
  return href
}

/** The inverse of `localise('zh', …)`: the English path of a served path. */
export function englishPath(path: string): string {
  if (path === '/zh/' || path === '/zh') return '/'
  return path.startsWith('/zh/docs/') ? path.slice('/zh'.length) : path
}

/** Where the switch goes from a page whose English path is `here` and whose language is `lang`. */
export function twinOf(lang: Lang, here: string): string {
  return lang === 'en' ? localise('zh', here) : localise('en', here)
}
