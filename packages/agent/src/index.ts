/**
 * Start it, and hear it.
 *
 * One package for the two halves of running an agent, which were three before
 * [0022](../../../doc/decisions-archive/0022-the-seams.md): `@lingtai/runtime` started
 * the process, and `conductor` owned both the hook wiring planted in the
 * worktree and the socket that catches what comes back. Starting a subprocess
 * and listening to it are one concern; the orchestrator's job is to decide that
 * a run should happen, not to hold its file descriptors.
 *
 * `@lingtai/hook` stays separate and unchanged — a compiled binary planted in
 * the worktree, not a library, with this package as the end that talks to it.
 */
export {
  RUN_LIMITS,
  missingToFailClosed,
  neverStarted,
  type AuthState,
  type AuthStatus,
  type Invocable,
  type RunLimit,
  type RunOutcome,
  type RunRequest,
  type Runtime,
  type RuntimeCapabilities,
  type Spawned,
  runtimeVersionOfEffect,
} from './runtime.ts'
export type { RunSandbox, RunSandboxDecision, SandboxPorts, WrapFailure } from './claude-sandbox.ts'
export { collidingDenies, SandboxRunRefused } from './claude-sandbox.ts'
export type { UserPermissions } from './codex.ts'
export { operatorCodexDenies } from './codex-sandbox.ts'
export { CLASSIC_COPILOT_TOKEN_SENTENCE, NO_COPILOT_TOKEN_SENTENCE, copilotSandboxedLaunch } from './copilot-sandbox.ts'
export type { CopilotSandboxPorts } from './copilot-sandbox.ts'
export {
  CLAUDE_CODE_CAPABILITIES,
  PROMPT_ELIDED,
  RECEIPT_TAIL_CHARS,
  TRACE_LINE_CHARS,
  createClaudeCodeRuntime,
  parseResult,
  sessionIdFor,
  traceOf,
  type ClaudeCodeOptions,
  type PermissionMode,
} from './claude-code.ts'
export {
  CODEX_CAPABILITIES,
  codexAccount,
  codexArgv,
  codexClose,
  codexHookArgs,
  codexOutcome,
  codexTrace,
  userPermissionsAt,
  createCodexRuntime,
  gitWritableRoots,
  type CodexAccount,
  type CodexClosed,
  type CodexOptions,
  type CodexReceipt,
  type CodexSandbox,
} from './codex.ts'
export { ACP_PROFILES, type AcpProfile } from './acp-session.ts'
export { RUNTIMES, ToolsCannotBeDenied, createRuntime, everyRuntime, type RuntimeOptions } from './runtimes.ts'
export { codexTextSpendBound, createCodexTextRuntime, type CodexTextOptions } from './codex-text.ts'
export {
  COPIED_ITEMS,
  liveRunDirFs,
  prepareClaudeRunDirectory,
  type ClaudeRunDirectoryOptions,
  type RunDirFs,
  type RunDirStat,
} from './claude-run-dir.ts'
export {
  AgentHostFailed,
  CLAUDE_ONLY_HOOKS,
  INTERSECTION_HOOKS,
  SUN_PATH_MAX,
  renderSettings,
  settingsPathFor,
  smokeTestFailClosedEffect,
  liveSmokeSpawn,
  socketPathFor,
  writeUnhookedSettingsEffect,
  writeHookWiringEffect,
  type HookWiring,
  type RenderOptions,
  type SmokeSpawn,
  type SmokeWhere,
} from './hook-config.ts'
export {
  createHookServer,
  observedCall,
  redact,
  runOutcome,
  serveHookServer,
  type Answer,
  type HookName,
  type HookServer,
  type HookServerOptions,
  type ObservedCall,
  type RegisteredRun,
  type RunReply,
} from './hook-socket.ts'
export {
  NO_RUN_LOG,
  RUN_LOG_DIR_MODE,
  RUN_LOG_END,
  RUN_LOG_MAX_BYTES,
  RUN_LOG_MODE,
  RUN_LOG_BEAT_MS,
  RUN_LOG_POLL_MS,
  RUN_LOG_QUIET_MS,
  RunLogFollowFailed,
  followRunLogStream,
  wholeLines,
  openRunLogEffect,
  runLogEnd,
  runLogEnded,
  runLogLine,
  runLogQuiet,
  taggedTrace,
  type FollowRunLogOptions,
  type OpenRunLogOptions,
  type RunLog,
  type RunLogEnding,
  type RunLogFollowed,
  type RunTrace,
} from './run-log.ts'
