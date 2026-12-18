---
source: doc/recipe.md
blob: 51de2a3a7f9409b6597376d40f297d46bad127b6
---

# 配方

*阅读并修改你的配方*

教程里的 `lingtai init` 写下了一个文件,即项目的 **recipe**(配方)。对这个项目来说,一次尝试要做什么,全由它说了算:哪个智能体写改动,用什么检查它,以及落地之前是否要有人批准。

## 它在哪里

`$LINGTAI_HOME/<project>/recipe.yml`,`LINGTAI_HOME` 默认是 `~/.lingtai`,所以 Chapter Garden 的配方在 `~/.lingtai/chapter-garden/recipe.yml`。

它**在你的仓库之外**,所以对它的修改从不出现在 diff 里。让智能体改不了它的,不是它在仓库之外,而是[沙箱](safety.md);不带沙箱的智能体能写你能写的任何文件,所以别让票去要求智能体编辑它。你可以手动编辑它。项目的日志(`prj-{project}`)记录了 Lingtai 读到的每个版本以及是谁做的;手动编辑会在下一次有东西读取该文件时被记录,所以两次读取之间保存两次只会留下第二次,而模式(schema)拒绝的文本哪里都不会记录。**没有任何东西会根据日志写回这个文件**:如果它不见了,尝试就会停下,直到你把它放回去。

## 一个选择会变成什么

一次尝试有十个固定的步骤:`claim`、`admit`、`prepared`、`design`、`implement`、`build`、`review`、`proposed`、`merge`、`end`。在某个步骤运行什么,写在 `steps:` 下,以步骤名为键。

| 你的选择 | 写在哪里 | 在哪个步骤起作用 |
|---|---|---|
| solo 还是 team,以及用哪些分支 | `mode`、`branch.main`、`branch.personal` | `admit` 从落地分支切出,`merge` 落地到它上面 |
| 接手谁的票 | `source.assignee` 下的 `take` | `claim` |
| 哪个智能体,以及它可以花多少 | `implement` 条目上的 `agent:`;`runtime.limits` | `implement` |
| 如何让一个 worktree 准备就绪 | `steps.prepared` | `prepared` |
| 评审之前必须通过什么 | `steps.build` | `build` |
| 谁来冷读 diff | `steps.review` | `review` |
| 落地是否要有人批准 | `steps.proposed` | `proposed` |

`mode` 是 `solo` 或 `team`,没有写明 mode 的配方就是 solo;[team.md](team.md)说明了 team 改变了什么。

## 一个节选

这是 `init` 在[继续深入](tutorial-more.md)中写下的配方,只保留了这里讨论的键。它是一份完整的配方:

```yaml
version: 2

branch:
  main: main

repo:
  remote: git@github.com:you/chapter-garden.git

env:
  plantAt: .env.local

runtime:
  agent: claude-code

steps:
  implement:
    - name: write the change
      agent: claude-code
      prompt: ''
  review:
    - name: review
      agent: claude-code
      prompt: ''
  prepared:
    - name: install
      run: npm ci
  build:
    - name: check
      run: npm run check
    - name: build
      run: npm run build
  proposed:
    - name: hold every attempt
      human: Land this? The setup was answered 'hold'.

source:
  tickets: db
  kinds:
    - bug
    - feature
    - documentation
```

要切换实现者,就改 `implement` 条目上的 `agent:`。写在那里的 `agent:` 优先;`runtime.agent` 只是在 `implement` 为空时内置实现者所用的值。

`runtime.limits` 不存在,这没有问题:省略的键取默认值,`lingtai doctor` 会打印每个值,并标注 `← default` 或它来自哪个文件。具体数值见[参考](reference.md)。

## 已声明,或取默认

你没写的步骤不会被跳过。`[]` 和省略这个键是一回事,没有声明任何内容的步骤会运行它内置的默认行为:

| 步骤 | 没有声明任何内容时 |
|---|---|
| `claim` | 队列取走一张票 |
| `admit` | 从落地分支切出分支和 worktree |
| `implement` | 一个智能体,用 `runtime.agent` |
| `merge` | 把分支落地到落地分支上 |
| 其余六个 | 什么都不运行 |

- **在某个步骤写下任何内容,都会取代它的默认行为,而不是在其上追加。**在 `merge:` 下写一个本想当作额外检查的 `run:`,同时也意味着落地不再发生。
- **`merge: []` 不会阻止落地。**让一次尝试停下来等人的,是 `proposed:` 下的 `human:`,也就是落地之前的那一步。

所以这个文件回答两个问题。评审之前有没有东西检查 diff?看 `steps.build`。落地是否要有人批准?看 `steps.proposed`;那里没有 `human:`,通过评审的尝试就会无人值守地落地。

## 做一处改动:加一个 hold

假设你的配方在 `proposed:` 下没有 `human:`,而你想批准每一次落地。在那里加一个条目:

```yaml
  proposed:
    - name: approve before landing
      human: Land this?
```

然后问一问 [`lingtai doctor`](cli.md),这个文件是否仍能解析:

```sh
lingtai doctor
```

项目那一行写着 `✓ recipe: chapter-garden`,后面跟着解析后配方的一个短哈希。文件一变,哈希就变,所以看到一个不同的哈希,就说明这次编辑被读到了。doctor 证明的是文件合法,而不是落地被拦住了;再看一遍 `steps.proposed`。

可以预料到的错误,是把同样的 `human:` 放到 `merge:` 下。doctor 会在同一行拒绝它:

```text
✗     recipe: chapter-garden
      …/chapter-garden/recipe.yml is not valid: steps.merge.0: the "ask first"
      action is a "human" at the "merge" step, and `human:` does not implement
      `merge` — it serves `proposed`: `merge` may not reach a person, …
```

`human:` 只服务于 `proposed`,别的步骤都不行。运行中的 daemon 会在下一次尝试时重新读取该文件,所以编辑无需重启就会生效,而且两个方向都一样:删掉一个 hold,下一次尝试就可能无人值守地落地。

### 用你自己的仓库?

setup 会针对仓库根目录的技术栈建议安装和构建命令:Node、Python、Go、Java 或 Rust。有 `requirements.txt` 而没有 `uv.lock` 或 `poetry.lock` 的 Python 项目,安装建议为 `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`;根目录还有 `manage.py` 时,构建建议为 `.venv/bin/python manage.py test`。

## 分诊

`triage:` 指定由哪个智能体来读规则回答不了的 hold,比如太大的票。新项目的配方自带这一块:实现智能体是 claude-code 时,setup 写入 `triage: { agent: claude-code }`;是 codex 时写入 `triage: { agent: codex, tools: full }`,此时分诊用 Codex CLI 自己的登录、带工具运行,不需要另配 API 密钥。无法分诊的实现智能体(copilot、antigravity)在 `claude-code` 已登录时用它,否则不写 `triage:`,并在 setup 的摘要里说明。限额不会写入,使用默认值(40 轮、5 分钟、每次 $0.50)。

删掉这一块即可关闭分诊;之后每个 hold 都等你处理。已有的配方不会被补上这一块。

## 其余所有的键

[插件](plugins/index.md)列出了每个键以及它可以写在哪里;`sandbox:` 不是插件,见[安全](safety.md)。

## 附录:Lingtai 自己的配方

这是开发 Lingtai 用的配方:[steven-zhc/lingtai](https://github.com/steven-zhc/lingtai) 的每一张票都按它走。它是执行机上的 `~/.lingtai/lingtai/recipe.yml`,取自 2026-12-03,只替换了一个值:Lingtai 自己生产数据库的主机名。注释是文件里原有的,说明了每个选择的理由。

```yaml
# How Lingtai works on Lingtai — the file every pass reads, outside every worktree
# so no agent can edit it. An edit reaches the next pass with no restart; the
# repository's `.lingtai/config.yaml` is an inert copy that nothing reads.
version: 2

# Team since 2026-11-22 (#1331): tickets assigned to steven-zhc land on
# branch.personal and reach main through a PR (0130, 0131).
mode: team

repo:
  submodules: false

source:
  # Priority order, earliest first; `documentation` is last so a doc ticket is
  # never taken ahead of a bug.
  kinds: [ bug, tech-debt, feature, documentation ]

  # Labels that keep an issue out of the queue. An epic is a table of contents,
  # not work (#126).
  exclude:
    - blocked
    - in-progress
    - lingtai:hold
    - epic

  # How long a failed attempt keeps its ticket out of the queue.
  backoff: 1h
  assignee:
    login: steven-zhc
    take: mine

env:
  # The test database is the one name an agent needs; Lingtai's own log
  # (LINGTAI_DATABASE_URL) is never given to it.
  required:
    - LINGTAI_TEST_DATABASE_URL

  # A value naming this host is refused before the claim — it is this system's
  # own production database (#51), on top of `prod` and `production`.
  refuseHosts: [ <production database host> ]
  # Where a worktree's copy of these values is written. Lingtai itself no longer
  # reads a `.env.local`; the agent gets them in its environment as well.
  plantAt: .env.local

# Every run of an attempt — the agents and the install and build commands — runs
# inside the sandbox (ADR 0127): the worktree, the mirror, the project's cache and
# the temp directory are writable; the keys and logins are not readable; only the
# built-in hosts are reachable. The merge is Lingtai's own and runs outside it.
# Measured green on 2026-11-16 (install, fmt, lint, typecheck, 585 test files)
# once #1235 gave pnpm 11 its store in the cache.
sandbox:
  enabled: true

steps:
  admit: []

  # A fresh worktree has no node_modules.
  prepared:
    - name: install
      run: pnpm install --frozen-lockfile
      timeout: 10m
      env: []

  # Experiment 015: does a design make the implementing run smaller? The order
  # matters — `file:` keeps what the action before it made.
  design:
    - name: shape it
      agent: claude-code
      model: claude-opus-5-5
      prompt: |
        Cite `file.ts:line` for every claim about what the code does today, and
        quote the comment or the ADR that makes it. A shape argued from memory of
        this codebase is the one thing the implementing agent cannot check.

        Behaviour here is settled by the log, and you cannot read it. Where the
        shape turns on what actually happened, name the event and the field that
        would settle it rather than asserting the behaviour.

        `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test` are what
        the `build` step runs. The integration half takes 803
        seconds and is out of reach inside a pass, so a shape whose only check is
        `pnpm test:integration` is one nothing can verify before the merge — say
        so where that is the shape, and name the unit-level claim that stands in.

        If the shape contradicts an accepted ADR, name it and say the answer is a
        superseding file rather than an edit. The decisions are append-only.
    - name: keep the note
      file: doc/design/{{issue}}.md

  # The implementing agent, on the cheaper model; the reviewer below is Codex,
  # so the review is a second opinion. `prompt: ""` adds nothing to the brief.
  implement:
    - name: write the change
      agent: claude-code
      model: claude-sonnet-5-5
      prompt: |
        Before each commit, run `pnpm fmt` and then `pnpm lint`, and commit what
        `pnpm fmt` changed. The `build` step refuses on `pnpm fmt:check` and
        `pnpm lint` before it runs the tests, and a refusal there costs a round.

  # The unit half only — the integration half runs after the merge (0060).
  # fmt and lint are their own actions so a refusal names which one, and they
  # run first because they take seconds. CI's check.yml runs both, and an agent
  # landing that skipped them turned main's CI red (2026-10-05, #376).
  build:
    - name: install
      run: CI=true pnpm install --frozen-lockfile
      timeout: 10m
      env: []
    - name: format
      run: pnpm fmt:check
      timeout: 5m
      env: []
    - name: lint
      run: pnpm lint
      timeout: 5m
      env: []
    - name: build
      run: pnpm typecheck && pnpm test
      timeout: 20m
      env: []

  # The cold reviewer: another model family than the writer's, so its blind spots
  # are not the writer's, told what this repository keeps getting wrong. Codex
  # came off once after a pass hit its quota (2026-10-21); back on 2026-10-24.
  review:
    - name: review
      agent: codex
      model: gpt-6-astra
      prompt: |
        This is an event-sourced scheduler that schedules its own development.
        Six shapes have produced real defects here. Look for them as well as the
        checklist above.

        1. **A comment that was true when it was written and is false now.**
           This repository's signature defect: it appeared six times in a single
           session. A lease duration that no longer exists; a `reconcile`
           described as running only at startup; a justification resting on
           "every merge already waits for a person" written after merges stopped
           waiting. Ask of every comment, doc line and ADR sentence near a
           behavioural change: does it still describe what the code now does?
           A stale claim is a finding, and its failure scenario is the next
           reader who believes it and acts on it.

        2. **A check that is present, reported, and not looking at the thing you
           think it is.** `#58`: the `merge` point renders as resolved and
           executes nothing. `#89`: `runtime.limits.turns` was declared in the
           recipe, carried through three layers, and handed to no runtime. Ask
           of any check the diff adds or touches: what exact input does it read,
           and is that input the thing its name claims? A check that cannot fail
           is worse than no check, because it is believed.

        3. **A guarantee that holds only because the single implementation is
           careful.** `work-loop.ts` invokes a subscriber with no `.catch` and
           depends on that subscriber never rethrowing. Ask whether the
           invariant would survive a second implementation written by somebody
           who had not read the first.

        4. **A projection that is not a pure fold.** A reducer may read the
           event and nothing else — no clock, no network, no environment.
           Anything time-dependent makes `lingtai projection rebuild` disagree
           with the live fold, and the two disagreeing silently is the failure.

        5. **A required field added to a shared type, with a hand-written
           literal missed.** `#89`'s first attempt added a field to
           `RuntimeCapabilities` and missed a literal in a package the change
           never opened. For every widened type: where else is this constructed
           by hand?

        6. **A name Lingtai reads for itself without the `LINGTAI_` prefix**
           (`#63`) — or a project's own variable wrongly given one. A project's
           file keeps its own names.

  # The router: which way a refusal goes. A red build and a failed re-verify go
  # back to the same worktree for free; findings and a moved base ask a judge.
  # A ceiling goes on in the same worktree. `needs-input` is left to a person. `tamper` is off here (doc/tamper-watch.md).
  proposed:
    - name: a red build is the agent's to fix, in the worktree it is already in
      judge: same-worktree
      when: red
    - name: a merge whose re-verify went red is the same fix on a moved base
      judge: same-worktree
      when: verify-failed
    - name: the lines or the approach
      judge: claude-code
      model: claude-sonnet-5-5
      when: findings
    - name: a base that moved under this branch
      judge: claude-code
      model: claude-sonnet-5-5
      when: conflict
    # A run stopped by a ceiling goes on in the same worktree,
    # its uncommitted work still there, each time spending a fix round; with none left it
    # is a person's. `same-worktree` never picks a restart (which starts from the
    # base and keeps nothing).
    - name: a run stopped by the ceiling goes on in the worktree it left
      judge: same-worktree
      when: budget-exhausted

  # Nothing holds before the landing; the lane is written out so an absent
  # `merge:` and `merge: []` can never be told apart by accident.
  merge:
    - name: land the branch
      merge: { strategy: merge-commit }

  end:
    - name: close the ticket
      when: landed
      close: true

    # A ticket ended by `lingtai close` closes its issue too.
    - name: close the ticket a person ended
      when: closed
      close: true

    # Landed tickets lose their arms and keep `agent/<n>`, the branch a person
    # follows from the merge commit.
    - name: sweep the arms
      refs: true
      when: landed

# Who is told, and never waited for. Desktop is for what nothing moves without.
# Telegram was removed 2026-10-31: it exited 1 within 0.1s on every event
# (49 in a day, lingtai doctor).
subscribers:
  - name: desktop
    on: [ IntegrationRefused, RunAwaitingInput, WaitStarted ]
    run: node apps/cli/src/notify.ts
    env: []

# Explain eligible waits once, without tools; each paid call is bounded.
triage:
  agent: claude-code
  limits: { turns: 100, wall: 15m, usd: 10.0 }

runtime:
  # Passes of this project in flight at once (0122 §1), with or without a daily
  # ceiling. limits.day_usd in ~/.lingtai/config.yml bounds a day's spend; with
  # none set, spend grows with this number.
  concurrency: 2
  # How much an agent is told about the attempts before it. `evidence` is sized
  # to hold one build failure's whole capture (#171).
  budget:
    evidence: 10200
    attempts: 5
    findings: 5
    diff: 400000

  # What may be spent (0108 §8): one agent run up to 350 turns and 75 minutes;
  # an attempt sends the agent back after a refusal up to 6 times and resolves
  # a conflict up to 6 times; a ticket starts over from the base up to 2 times.
  # Turns are priced per model.
  limits:
    run: { turns: 350, wall: 75m }
    attempt: { refusalFixes: 6, conflictResolutions: 6 }
    ticket: { newAttempts: 2 }

  # The pass's own runtime; a step's `agent:` overrides it.
  agent: claude-code

branch:
  main: main
  personal: steven-zhc/studio

# The agent that writes a PR's title and summary, and the CI a PR waits on
# (0131 §5–§6). `check` is the job in .github/workflows/check.yml.
pr:
  agent: claude-code
  ci:
    provider: github-actions
    required: [check, integration (sqlite), integration (postgres)]
    timeout: 60m
```

## 下一章

[检查与花费](checks-and-spend.md)
