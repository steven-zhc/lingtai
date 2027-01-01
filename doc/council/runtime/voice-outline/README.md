# Voice Outline — Orca orchestration transport fix

## Current status (2026-12-30)

**V3 installed by owner on Studio; live human input and real Council worker
callbacks verified.** See [the V3 live test record](../../2026-12-30-voice-outline-v3-validation/record.md).
A fresh ordinary Claude session retained the outline/confirmation flow, and
fresh Chair proposal and review callbacks passed without manual confirmation,
including real idle-item and SOUL/MEMORY preambles. This does not certify
physical microphone capture, every future wrapper, or all registered Bot routes.

### V2 regression and V3 fix
During the real #938 meeting, V2 still entered the voice-outline gate on
`worker_done` callbacks preceded by Orca's SOUL/MEMORY reload or idle-item
reminder. A transcript of the first blocked review shows a complete, valid
mail frame at character 6,355, preceded by the SOUL and MEMORY refresh.
The later combined-design review had the same framing but no preamble and
passed. The first proposal callback was rewritten after an idle-item reminder.
The owner manually released the blocked review as spoken; subsequent
queued replies and the final review reached the Chair. This was not a
design approval.

V3 recognizes these version-matched Orca context preambles plus the
complete SDK mail frame and trailer, including batched callbacks. It does
not exempt arbitrary SDK text, owner-message markers, or merely `raw:` in
the middle of spoken text. It retains V2's format-detection limitation:
plain Markdown context blocks have no universal end delimiter, and an SDK
user deliberately pasting a complete matching frame could match it. This
is not authentication and never authorizes any action. Unknown wrappers
or malformed frames still use the original outline path.

Native regression: V2 failed four new preamble/batch cases (26 pass,
4 fail); the V3 candidate passed all 30 tests in the native Claude plugin
runtime. Six additional cases were added for fresh side-chat context,
skills refresh, owner-marker rejection and CRLF. The full 35 behavioral
cases passed in a local Bun harness with mocked model/UI. The installer
requires the expanded native 36-case suite before replacement. The earlier
native rerun was blocked by the execution environment's potential external-data
transmission check. The owner subsequently installed the exact V3 hash;
the installer output was not independently captured in this retest.

**Earlier V2 installed and passed live local validation.** See
[the V2 test record](../../2026-12-30-voice-outline-v2-validation/record.md).
A human SDK input was outlined and required sending confirmation; an
independent Chair/Reliability question/status exchange completed without
confirmation, with both original bodies retained verbatim.

### Earlier V1 regression


V1 was installed and tested live: Bot-to-Bot mail passed in both directions,
but ordinary human input no longer got a confirmation. **V1 is defective.**
[Retest evidence and root cause](../../2026-12-30-voice-outline-retest/record.md).

The original voice-outline plugin treats SDK, composer and bridge input as
potentially spoken. Orca uses SDK for both agent mail and personal input.
The first smoke test established that a raw marker in the body is not
enough, since the From/Subject envelope is prepended ahead of it. V1
also checked Node's `process.env`, but Claude Code's native mod sandbox
does not expose `process`. The catch handler forwarded every SDK prompt
without processing it. The problem was reproduced in `claude plugin test`,
not inferred only from symptoms.

V2 uses SDK origin and the **complete Orca 1.4.327 mail format**:
From/Subject, a recognized orchestration type, the 60-character divider,
and the Agent mail guidance trailer. The new predicate is independent of
Node globals and forwards an exact matching event unchanged before
voice-outline processing. Normal inputs and the manual raw/原话 bypass
retain their original behavior. This is transport-format detection, not
authenticated sender identity: a deliberately pasted exact mail frame in
an SDK session may match it. Unexpected formats fall back to confirmation.
No security, decision or publication approvals are changed.

## Check and install

    python3 doc/council/runtime/voice-outline/install.py
    python3 doc/council/runtime/voice-outline/install.py --install

The installer checks the exact known original, V1, V2, or V3 hash; applies
the necessary patches to a temporary copy; and runs Claude Code's native
`claude plugin test` with `native.test.ts`. It refuses unknown versions.
Only `--install` replaces the live hook atomically after making a unique
backup. It is a no-op on the verified V3 source. The historical Bun-only
`test.ts` and the first patch are retained to reproduce the V1 mistake;
they are not V2 qualification tests.

The original live hook is
`~/.claude/skills/voice-outline/hooks/register.ts` (the skills path is a
symlink into the user's Claude Code Pulse checkout on Studio). To restore
a known-good pre-V1 hook, use the backup from the first install rather than
a V1 backup. Start fresh sessions after any change.

## Verification

- V1: Bot mail round trip observed, but human SDK confirmation regressed.
- V2: all 18 native tests passed. Installer upgrade paths from original
  and V1, backup and idempotency checked using temporary copies.
- Live V2: **installed by owner and validated** on local Claude SDK
  question/status mail and ordinary input. Worker/remote formats and
  microphone recognition are not yet live-validated. Plain cross-host
  `worker_done` worked, but the real Council revealed the preamble regression.
- V3: check and install with the commands above, then test ordinary human
  input and a fresh Chair message that causes a long remote `worker_done`
  callback after a harmless SOUL/MEMORY refresh or idle reminder.

After installation, start a fresh ordinary Claude session and send a
harmless long (>120 characters) prompt; verify the confirmation appears
before the model responds. In a separate fresh Chair side chat, send a
question over 120 characters with no raw prefix to a fresh Reliability
chat, then have it reply with a status over 120 characters, also without
raw. Verify both execute without a voice-outline question and transcript
text is unchanged other than normal Orca framing. Test worker and remote
transport separately before enabling them. Include concurrent worker
completions, and check that callbacks with actual Orca-generated context
are neither rewritten nor paused; keep the in-meeting #938 regression as
a distinct test from a plain mail frame. Do not auto-answer existing
pending confirmations or bypass security/design approval gates.
