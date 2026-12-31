import workspace from '../../../package.json' with { type: 'json' }

/** The workspace's version, the same one `lingtai version` says (`apps/cli/src/version.ts`). */
export const LINGTAI_VERSION: string = workspace.version
