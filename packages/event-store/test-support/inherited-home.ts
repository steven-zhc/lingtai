/**
 * A test run does not inherit the `LINGTAI_HOME` its shell exported (#1736).
 *
 * `LINGTAI_HOME` set means *this environment names a home of its own*: its
 * `config.yml` is read and its `locks/` is used, under test as anywhere else.
 * That is right for a home a test made for itself, and wrong for the
 * operator's real one, which a run inherits whenever the shell exports it for
 * the daemon, the board and the CLI. Nothing can tell the two apart once the
 * run has started, so the inherited one is removed before it starts.
 *
 * **Deleted, never emptied.** `stateDir` reads the variable with `??`, so an
 * empty string would become the state directory. An exported empty string is
 * deleted the same way.
 *
 * The root `vitest.config.ts` calls this on `process.env` at module scope:
 * vitest copies the main process's environment into each worker after the
 * config has loaded, and the integration project's `globalSetup` runs in that
 * same main process. A test that wants a home assigns one itself.
 */
export function dropInheritedHome(env: NodeJS.ProcessEnv): void {
  delete env['LINGTAI_HOME']
}
