/**
 * Ad-hoc sign a file on macOS, then verify the signature, throwing with
 * codesign's own output when either step fails. A release never ships an
 * unverified executable (#1739).
 *
 * `--force` replaces whatever signature is there: the linker's ad-hoc one that
 * `bun build --compile` leaves, or a Developer ID one the payload invalidated.
 */
import { spawnSync } from 'node:child_process'

export function signAdHoc(file: string): void {
  run('codesign', ['--sign', '-', '--force', file])
  run('codesign', ['--verify', '--strict', file])
}

function run(command: string, args: string[]): void {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} failed: ${result.error?.message ?? `exited ${result.status}`}\n${result.stdout}\n${result.stderr}`,
    )
  }
}
