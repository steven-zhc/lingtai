# doc/zh — the Chinese pages

For pages eligible under [`isBilingual`](../../apps/site/src/lib/docs.ts), put the translation of `doc/<path>.md` at `doc/zh/<path>.md`. The site uses it at `/zh/docs/<slug>/`. The translation starts with this front matter, which names the git blob of the English file it was translated from:

```
---
source: doc/<path>.md
blob: <40 lower-case hex characters>
---
```

`blob` is `git hash-object doc/<path>.md` taken at the moment of translating, over the bytes as committed (a machine with `core.autocrlf=true` would hash different bytes). When the English file's blob is no longer that one, the Chinese page says at its top that the English page has changed since, and links to it. `pnpm docs:zh` lists every translation as current, behind, missing, malformed or orphaned. It also reports directories it cannot read as `unreadable`. A stale translation does not fail the command.

English is the source and changes first; a translation never carries a fact the English page lacks. Write every relative path exactly as the English page does (`img/x.svg`, `concepts.md`): a translation is resolved as if it sat at its English path, so do not add an extra `../`. Code terms in backticks — step names, labels, keys, commands — are never translated. This file is not a page.

## Terms

| English | 中文 |
|---|---|
| ticket | 票 |
| attempt | 尝试 |
| run (one agent invocation) | 运行 |
| step | 步骤 |
| board | 看板 |
| receipt | 收据 |
| land, landed | 落地 |
| refuse, refusal | 拒绝 |
| fix round | 修复轮 |
| review, reviewer | 评审、评审者 |
| check | 检查 |
| spend, ceiling | 花费、上限 |
| sandbox | 沙箱 |
| personal branch | 个人分支 |
| draft PR | 草稿 PR |
| waiting on you | 等你处理 |
| Lingtai, recipe, daemon, worktree, solo, team, hold | not translated |
