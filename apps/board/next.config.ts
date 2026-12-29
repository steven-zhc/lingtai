import type { NextConfig } from 'next'

const config: NextConfig = {
  // Next writes an `AGENTS.md` and a `CLAUDE.md` into this directory on every
  // start, describing its own conventions. Two of them were committed here
  // before anybody noticed, and a directory-level `CLAUDE.md` is read as
  // project instructions by an agent working in it — so a generated file
  // becomes an instruction nobody wrote. Every agent in this repository
  // commits with `git add -A`, which is how they get in.
  agentRules: false,
  // The addresses `boardReachHost` hands out for the two wildcard hosts the board starts on (packages/env), which the dev
  // server refuses with 403 for every page script unless named (#1981). Next compares the hostname a URL parser gives, and
  // that keeps the brackets of an IPv6 literal, so `'::1'` would never match. Nothing wider: no wildcard, no LAN name.
  allowedDevOrigins: ['127.0.0.1', '[::1]'],
  // Localhost, one user. See doc/decisions-archive/0008-nextjs.md for why there is no
  // auth here and what has to change before that stops being true.
  // Every workspace package the board reaches. They ship as TypeScript source
  // with no build step (doc/decisions-archive/0010), so Turbopack compiles them here.
  transpilePackages: [
    '@lingtai/conductor',
    '@lingtai/recipe',
    // The recipe file and the host read, which `@lingtai/recipe` no longer holds (0128 §8, #1172).
    '@lingtai/project',
    // The recipe reads the host's facts through it (#1147); it ships as source like the rest.
    '@lingtai/sandbox',
    '@lingtai/domain',
    '@lingtai/env',
    '@lingtai/github',
    '@lingtai/event-store',
    '@lingtai/setup',
  ],
  // The trace viewer finds its files with `require.resolve('playwright-core/package.json')` at request time (#1650); bundled,
  // that resolve would become a module id and name no directory.
  serverExternalPackages: ['playwright-core'],
  // What `pnpm build` ships (#183, 0049): a `server.js` and only the files it
  // traces, rather than a tree that needs `pnpm install` beside it.
  output: 'standalone',
  // Without this the board would optimise images with `sharp`, whose only file
  // is a `.node` built for one platform. The board renders `next/image`
  // nowhere, so it costs nothing. It does not stop Next's own server trace
  // naming sharp — `apps/release/src/build.ts` prunes that, and its test fails
  // if a `.node` file is left in the output.
  images: { unoptimized: true },
  // The build id is a directory name under `.next/static/`, and Next's default
  // is random — so two builds of one commit were two layouts. `pnpm build`
  // passes the commit; `next build` alone keeps the default.
  generateBuildId: () => process.env['LINGTAI_BUILD_ID'] ?? null,
  // The error page's facts name the board's commit (#1573). Inlined into the client bundle at build, so it is there when
  // the route that would have answered it is not; `dev` outside a checkout, as `build.ts` says.
  env: { LINGTAI_BOARD_COMMIT: process.env['LINGTAI_BUILD_ID'] ?? 'dev' },
}

export default config
