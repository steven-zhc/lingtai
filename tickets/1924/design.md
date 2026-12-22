The ticket already settles the whole design, so there's no separate design note for this change. The code matches what it says:

- **The PATH warning:** `packages/setup/src/detect-setup.ts:475` builds the Django check with no `tool`. The field is already declared on `build` at `detect-setup.ts:49`: *"what to look for on PATH when the command's first word is not it"*. Adding `tool: 'python3'` there fixes both PATH probes at once.
- **Edges:** none are left open. Restarts, retries and concurrent runs don't apply to a wording change and one detector field.
