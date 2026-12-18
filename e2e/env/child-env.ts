// The environment `e2e:start` gives the board and the daemon: the run's `E2E_*` names set as the `LINGTAI_*` ones they read.
export interface Refusal {
  readonly refused: string
}

export function childEnv(source: Record<string, string | undefined>): Record<string, string | undefined> | Refusal {
  const home = source.E2E_HOME
  if (home === undefined || home === '') {
    return { refused: 'E2E_HOME is not set; e2e:start never runs against ~/.lingtai' }
  }
  const env = { ...source }
  env.LINGTAI_HOME = home
  // An operator's own exported port or host must never decide where the e2e board binds.
  delete env.LINGTAI_BOARD_PORT
  delete env.LINGTAI_BOARD_HOST
  if (source.E2E_BOARD_PORT) env.LINGTAI_BOARD_PORT = source.E2E_BOARD_PORT
  if (source.E2E_BOARD_HOST) env.LINGTAI_BOARD_HOST = source.E2E_BOARD_HOST
  return env
}
