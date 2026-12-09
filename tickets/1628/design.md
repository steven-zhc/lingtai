I don't think this change needs a design note: the code matches the ticket line for line, so there's no decision the ticket leaves open.

- **The fix spot:** `RUNTIMES['claude-code']` is at `packages/agent/src/runtimes.ts:110-114`. It passes only `binary` and `permissionMode` today.
- **The plumbing already exists:** `createClaudeCodeRuntime` takes an optional `extraArgs` (`packages/agent/src/claude-code.ts:321`). That list reaches `argsFor` both when the run is launched (`:449`) and in `invocation` (`:431`), and `argsFor` appends it to the command line (`:296`). So a unit test that goes through `invocation` will see the two new flags.
- **#1614 hasn't landed:** nothing in `packages/agent/src` mentions a `'discussion'` tools value yet, so `tools: 'none'` is the only row that needs the flags.

The bug in this ticket also hit this session. The pass prompt arrived rewritten by the same `prompt.submit` dictation hook, as a short Chinese summary. The summary said it had not acted on the pass instructions, and it asked whether you wanted those instructions followed or only a summary of them. The hook kept your full text as extra context and marked it as the version to trust, so I followed that.
