---
ticket: 1739
title: "bug(release): the macOS hook in the release is signed and verified, and
  built by bun 1.4.5"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.097245
  estimated: 0
  unpriced: 5
files:
  - .github/workflows/integration.yml
  - .github/workflows/release.yml
  - apps/release/integration/build.test.ts
  - apps/release/src/binary.ts
  - apps/release/src/build.ts
  - apps/release/src/sign.ts
  - tickets/1739/design.md
landed: 2026-12-11
domain:
  - release workflow (.github/workflows/release.yml)
  - integration workflow (.github/workflows/integration.yml)
  - buildAttemptAssets (apps/release/src/build.ts)
  - signAdHoc helper (apps/release/src/sign.ts)
  - buildBinary (apps/release/src/binary.ts)
  - lingtai-hook binary (packages/hook/bin/lingtai-hook)
  - build.test.ts hook signature assertion
    (apps/release/integration/build.test.ts)
  - bun toolchain version (bun-version 1.4.5)
summary: The release's macOS hook is now built by bun 1.4.5 (bumped in
  release.yml and integration.yml) and ad-hoc signed and verified with `codesign
  --verify --strict` in `buildAttemptAssets` on darwin, through a shared
  `signAdHoc` helper. The test asserts the hook's signature rather than its exit
  code, because a stock macOS 27 Mac SIGKILLs an unsigned or linker-signed hook
  while GitHub's macOS 15 runners do not.
---

# #1739 bug(release): the macOS hook in the release is signed and verified, and built by bun 1.4.5

- [design.md](design.md)
