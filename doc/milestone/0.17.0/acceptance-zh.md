# 0.17.0 验收手册

*2026-12-07，0.17.0 合进 `main`（#1718）之后写的；2026-12-09 改成在 **Foundry** 那台机器上走，代码是 `main` 的 `a2eb1a0`（PR #1728、#1732 合进之后）；2026-12-13 按 0132 的最新设计改了第 1 块和第 1A 块：cases 挪到 `implement`，种子按数据种类分（PR #1756）。按顺序走，每一步写了做什么、应该看到什么。看到的不一样，记下步骤号和实际输出，交给 Claude 开票。*

**2026-12-18 改**：原来的第 0 步和第 1 块（在 Foundry 上用 chapter-garden）删掉，换成新的第 1 块：在 Studio 上拿 Django 版 LocalLibrary（Python，SQLite）从头走一遍。以后文档的示例是 LocalLibrary 的两个版本：Express（第 1B 块）和 Django（第 1 块），chapter-garden 不再用。

0.17.0 一共关了 90 多张票，分成十块。第 1 块（验收主线）最大，也最值得仔细看；第 1A 块（种子）在 **Studio** 上用 lingtai 走，因为 chapter-garden 没有可造的状态；第 9 块（每张票一个文件夹）是 12-07 之后才加进来的；其余几块大多看一眼页面或跑一条命令就能确认。

**12-07 之后合进来的**：#1719、#1720（Chromium 第一次用时自己下载）、#1722–#1724（每张票一个文件夹，第 9 块）、#1726（`verify` 的输出上色）、#1727（review 的 diff 里纯改名不占篇幅）、#1729–#1731（PR 的 CI 修好、`ci-timeout` 说出哪个检查没来）。另外 design 的几个 action 改回**按顺序一个一个跑**（`4fd1cbfdb`）：两个 action 同时往一次 attempt 里追加事件，每次都撞版本号，#1719、#1722 卡在 design 十几次。

**12-12、12-13 改了设计，已落地的**：#1752（cases agent 挪到 `implement`，和实现者同时起，看不到实现代码；`acceptance:` 写在 `design` 下按名字拒绝）、#1713（cases 提交前小模型检查每一步都是 runner 能做的）、#1714（红了以后修复 agent 和 cases agent 一起再跑，cases 只能引着票改）、#1751（`do: open /path at W×H`）、#1753（文档）、#1754（`seed show`）。

**12-13 改了设计、已落地的**：种子一种数据一个，状态是参数，用 `needs:` 串起来（0132 §12–§13，PR #1756）。#1757（`needs` 和拒绝）、#1758（一条 `given:` 从顶上跑整条链）、#1759（灵台自己的种子换成 `project`、`ticket`、`attempt`、`pr-history`，删掉 `attempts-past-admit`）、#1760（write-seed 技能）、#1761（文档）。

**12-20 全部重跑**：#1881–#1889 落地、daemon 重启到 `b7c5782` 之后，拿 MDN 原版的两个新克隆注册成新的本地项目 `django-rerun`、`express-rerun` 从零走第 1、1B 块，加 1A 的 list/show/run 和 2、4、6、7、9 的快检；1C 的票都关了，不重跑。结果写在各步骤标记的第一行（**12-20 重跑**），发现在记录表末尾。

**12-15 第 1A 块重新规划**：1A.3 连着失败三次，最后一次种子都 took 了，看板上却看不到那张票。原因不在流程，在种子造出来的状态和环境：见第 1A 块开头和记录。

**测试标记**：每一步标题下面一个标记：✅ 已测（日期、结果）、🟡 测了一半、⬜ 未测。看到的问题写在文末记录里，带票号。

还没做、这次**不验**的：#1642（`check: style`）、#1725（`verify --branch` 另建 worktree）。

## 第 1 块：Python 项目从头走一遍 —— Django LocalLibrary（12-18 起，替换原来在 Foundry 上用 chapter-garden 的第 0 步和第 1 块）

**为什么换**：chapter-garden 没有数据也没有业务规则，验收能写的东西太少；而且灵台不挑被测项目的语言，这一点还没有在一个非 Node 的项目上验过。这一块拿 MDN 的 Django 版 LocalLibrary 从零走一遍，和第 1B 块的 Express 版是**同一个图书馆、同一套业务**，只是语言和数据库不同。以后的文档也让读者在这两个里选一个。

应用是 [steven-zhc/django-locallibrary-tutorial](https://github.com/steven-zhc/django-locallibrary-tutorial)，fork 自 [mdn/django-locallibrary-tutorial](https://github.com/mdn/django-locallibrary-tutorial)（CC0，Django 6.1，需要 Python 3.12 以上）。数据库默认是 **SQLite**（`locallibrary/settings.py`，`db.sqlite3`），不用装数据库，也不下载任何东西。数据是作者、体裁、语言、书、书的副本（`BookInstance`）；副本有状态（维修、借出、可借、预留）、归还日期 `due_back` 和借书人 `borrower`，`is_overdue` 是“今天晚于归还日期”（`catalog/models.py`）。借阅相关的页面要登录。

**和 Express 版不一样、要特别看的地方**：

- **仓库里没有示例数据**。`migrate` 之后是一个空库，书、作者、副本都要靠种子造。这一块里种子不是可选的。
- **SQLite 是一个文件，重启不会清空它**。Express 版的内存 MongoDB 随应用重启而清空，所以不需要 `reset`；这里不清空的话，上一个用例造的数据会留给下一个用例。`verify init` 应该自己想到这一点。
- **这次注册成 GitHub 项目**，票是 fork 上的 issue。第 1B 块走的是本地项目，两条路各走一次。

下面的 `lt` 同第 1B 块：`node /Volumes/Forge/workspace/lingtai/apps/cli/src/entry.ts`。#1850 落地之后，在项目的检出里可以不写 `--project`。

### 1.1 准备

> **12-20 重跑** ✅ · MDN 原版新克隆 `django-rerun`（`e93dc17`），本地项目 `django-rerun`：venv、migrate、`collectstatic` 后 43 个测试全过
>
> **🟡 通过，文档漏了一步 · 12-18** · 克隆、装依赖都好；`manage.py test` 先出 24 个 error（`Missing staticfiles manifest entry`），因为设置用的是 whitenoise 的 manifest 存储，要先 `collectstatic`（项目 README 第 47 行写了，本文漏了）。加上后 43 个测试全过，空库首页全是 0

| # | 做什么 | 应该看到 |
|---|---|---|
| 1.1.1 | `git clone https://github.com/steven-zhc/django-locallibrary-tutorial /Volumes/Forge/workspace/django-locallibrary && cd /Volumes/Forge/workspace/django-locallibrary` | 克隆下来，`origin` 是你的 fork |
| 1.1.2 | `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt` | 几秒钟装完，没有报错 |
| 1.1.3 | `.venv/bin/python manage.py migrate && .venv/bin/python manage.py collectstatic --noinput && .venv/bin/python manage.py test` | 迁移建出 `db.sqlite3`；测试全过（43 个）。不先 `collectstatic`，24 个测试报 `Missing staticfiles manifest entry` |
| 1.1.4 | `.venv/bin/python manage.py runserver 127.0.0.1:3200`，打开 http://127.0.0.1:3200/catalog/，看完 Ctrl+C | 首页的统计全是 0，这是对的：空库 |
| 1.1.5 | `rm db.sqlite3` | 1.1.3 造的库删掉，后面由灵台的环境自己建 |
| 1.1.6 | `pnpm lingtai doctor`（在灵台目录） | daemon 不落后 |

### 1.2 注册项目：灵台能不能认出这是一个 Python 项目

> **12-20 重跑** ✅，有四个发现 · 认出 Python（#1876）；试构建红时 #1886 的话出来了（*the checks are a guess … Edit is where to add it*，默认 *edit*），补上 `collectstatic` 后试构建通过。但：一路回车接受默认值**根本不跑试构建**（*trial not run — the defaults never run it*）；先 `collectstatic` 再 `test`，写进 recipe 成了先 `test` 再 `collectstati…`（顺序反了、名字截断，手改）；“在沙箱里跑 agent 和 build 命令？”的后半句过时；`.venv/bin/python is not on this machine's PATH` 是误报；输出里有一行 `ticket snapshot decode failed, reducing from version 1`
>
> **✅ 通过（#1876 复查）· 12-19** · 认 Python 了：在 scratchpad 里新克隆 fork 的 `main`，用 `add` 自己的探测（`detectSetupEffect` + `liveSetupReader`，不注册、不碰现有 recipe）得到 install `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`（*requirements.txt is at the root with no uv.lock or poetry.lock*）、build `.venv/bin/python manage.py test`（*manage.py is at the root*）。但只照这两条，试构建会红：同一个克隆里跑出 `FAILED (errors=24)`，还是 1.1 那个先要 `collectstatic` 的问题，向导不知道 whitenoise 的 manifest 存储，要人在 install 后面补一句。没重跑 `add`，现有项目没动。**12-18**：🟡 通过，向导没认出 Python（→ #1876）· 机器改用 `github.auth: gh` 后，`lingtai add steven-zhc/django-locallibrary-tutorial --mode team` 注册成团队项目，个人分支 `steven-zhc/studio` 从 `main` 切出并推上去，标签 `feature`/`tech-debt`/`lingtai:hold`/`lingtai:pr-fix` 建好。**向导没认出 Python**：只有 `requirements.txt` 时不提 install 和 build（→ #1876），用 `--install`/`--build` 补上（venv + `pip install` + `collectstatic`，检查 `manage.py test`），试构建 16 秒通过。之前在本地项目 `django-locallibrary` 上做的 1.3–1.5 搬了过来，没重跑：种子、`write-seed` 技能、cases 示例快进推到 fork 的 `steven-zhc/studio`（`fc1e821`），recipe 的 `design`/`cases`/验收/`acceptance-red` 判官和 `verify:` 抄进新 recipe（备份 `recipe.yml.bak-20261218-after-add`）；本地项目挪到 `/Volumes/Forge/lingtai-removed/django-locallibrary-20261218/state`

```
pnpm lingtai add
```

选 `steven-zhc/django-locallibrary-tutorial`，模式 **team**，个人分支用向导给的默认值，只领指派给 steven-zhc 的票。如果向导说 GitHub App 没装在这个仓库上，按它给的链接装好再继续。

**这一步看的是跨语言**：

- 向导提出的**准备工作区**命令是建虚拟环境并装依赖（比如 `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`），**build 检查**是 `manage.py test`。它提出的是 `npm ci` / `npm test`，或者什么都不提，都记一条发现；
- 试构建在一个临时 worktree 里跑这两条，通过；
- `pnpm lingtai status django-locallibrary-tutorial` 有这个项目，recipe 不是 `INVALID`。

### 1.3 起草环境：`verify init`

> **12-20 重跑** ✅ · `reset` 是 flush，库在 `{run:dir}`，`DJANGO_DEBUG`；`genre` 第一轮证明并落到 `lingtai-base`（`d7d7d79`），$0.49；Yes/No 确认能用。`open:` 被起草成 `…/catalog/`，见 1.6
>
> **✅ 通过，有一个发现 · 12-18** · 草稿好：`reset` 是 `manage.py flush --no-input`，库在 `{run:dir}/db.sqlite3`（`DATABASE_URL`），虚拟环境也建在 `{run:dir}` 下。确认那一问能用 `expect` 驱动，但 pty 要设宽度（不设时提问被拆成一字一行）。示例种子 `genre` 用 ORM（`manage.py shell`）；两次起草一次 took 一次没 took，落地的那个在真正跑种子的目录里找不到 `manage.py` → #1874。两次约 $0.66

```
cd /Volumes/Forge/workspace/django-locallibrary
lt verify init --name web
```

应该看到：agent 只读仓库，起草 `verify.environments.web`，灵台真的起一次直到 `ready` 应答，打印草稿，问 yes / no（默认 No，要把光标移到 Yes）。

- `setup` 建虚拟环境、装依赖；`start` 先 `migrate` 再 `runserver 127.0.0.1:{port:web}`（或者把端口写进 `env`）；`ready` 是 `/catalog/`；
- **要有 `reset`**，而且是清空数据库的，比如 `.venv/bin/python manage.py flush --noinput`，或者删掉库文件再 `migrate`。没有 `reset` 的话，每个用例之前会重启应用，但 `db.sqlite3` 还在，数据会串到下一个用例：记一条发现，先手动在 recipe 里加上 `reset` 再往下走；
- 库文件最好不在检出里（比如用 `DATABASE_URL` 指到 `{run:dir}` 下面），这样两个环境不会共用一个库。写在检出里也能跑，记下它选了哪个；
- **示例种子**按数据种类起名（比如 `author`），造数据的办法记下来：用 Django 的 ORM（`manage.py shell -c "…"`），还是走网页表单（要登录）。种子在沙箱里跑，两种办法沙箱是否都允许，这一步会见分晓；
- `e2e/seeds/<名字>/SEED.md`、`.claude/skills/write-seed/SKILL.md`、`e2e/example.md` 由 `verify init` 自己提交到落地分支并推上去。

### 1.4 写种子：`seed write`（每个大约 $0.2）

> **12-20 重跑** ✅ · `author`、`book`（needs author、genre）、`bookinstance` 都第一轮证明，约 $0.57。`seed run` 一句话“一本 The Name of the Wind 借出、2027-01-15 归还”整条链 took，书页显示 *On loan* Jan. 15, 2027。环境准备（pip install）约 4 分钟一句输出都没有
>
> **✅ 通过，链要分开跑 · 12-18** · `author` 第一轮 took；`book` 的 `needs` 是 `[author, genre]`，第一次被坏掉的 `genre` 拖住（#1874），`seed write` 重写 `genre` 后再写 `book` 就 took；`bookinstance` took。四个种子都走 ORM，先 `cd ../../..` 回到项目根。`seed run` 一句话要“两本副本”时答 *no seed fits*：一条链里每个种子只跑一次，`bookinstance` 一次造一本。改成一句一本：四环都 took，书页显示作者、体裁和一本 *Available*。写种子约 $1.2

一种数据一个种子，先写上游再写下游：

```
lt seed write "an author with a given first and family name"
lt seed merge author
lt seed write "a book with a given title by a given author, in a given genre"
lt seed merge book
lt seed write "a copy of a book with a given status, and a due-back date when it is on loan"
lt seed merge bookinstance
```

应该看到：同第 1B.4 块：每个种子在自己的分支上写，自己试跑，一般第一轮就 took；`book` 的 `needs` 是 `author`，`bookinstance` 的 `needs` 是 `book`；书名、名字、状态、日期都是参数。然后：

```
lt seed run "two copies of The Name of the Wind by Patrick Rothfuss, one available and one on loan due back 2027-01-15"
```

链是 `author → book → bookinstance`，因为空库里什么都没有，**每一环都是 took**，没有 skipped。打开最后打印的地址，书的详情页列出两个副本，一个 *Available*，一个 *On loan*，带归还日期。

### 1.5 接上验收

> **12-20 重跑** ✅ · recipe 有效（检查顺序手改之后）
>
> **✅ 通过 · 12-18** · 照抄 `steps:`，build 是 `.venv/bin/python manage.py test`；recipe 有效。备份 `recipe.yml.bak-20261218-pre-acceptance`

备份 recipe，`steps:` 下同第 1B.5 块，只是 build 的命令换成 1.2 里向导写的那条：

```yaml
  design:
    - name: shape it
      agent: claude-code
      prompt: ""
    - name: keep the note
      ticket: tickets/{{issue}}
  implement:
    - name: write the change
      agent: claude-code
      prompt: ""
    - name: cases
      acceptance: claude-code
  build:
    - name: test
      run: .venv/bin/python manage.py test
    - name: acceptance
      verify: web
  proposed:
    - name: each red acceptance line is the code's, the cases', the tooling's or a flake
      judge: claude-code
      model: claude-sonnet-5-5
      when: acceptance-red
```

`pnpm lingtai status django-locallibrary-tutorial` 不是 `INVALID`。

### 1.6 开一张票，看它走完（会花一张票的钱）

> **12-20 重跑** ✅ 落地 · 本地票 #1，第 2 次 attempt，验收 2/2，落到 `lingtai-base` 的 `7196120`，约 $3.1 + 估算；`tickets/1/` 有 `TICKET.md`、`design.md`、`cases.md`、`cases.steps.json`。第 1 次：cases agent 先问打开哪一页（答了推荐的），然后验收 0/2——runner 把用例路径接在 `open:` 后面（`packages/verify/src/run.ts:434`，`:402` 同样），`…/catalog/` + `/catalog/books/` 成了 `/catalog/catalog/books/`，404；这个红没判成工具，而是 cases agent 提异议、停下等人。把 `open:` 改回站点根后 `start-new-attempt` 就过了
>
> **✅ 落地；1.6.4 的验收绿由 1.7 补证 · 12-19** · #1877、#1878 落地后在同一份代码（`c5ec83a`）上手工复跑 cases，两个用例都绿（见 1.7），12-18 红的两处都是灵台的问题，现在修好了。没为它再跑一张票。**12-18**：🟡 落地了，但验收的 check 一条也没真过（→ #1877）· fork 上开 #1，`now` 后 28 分钟落地到 `steven-zhc/studio`（`285a901`），$1.40 + ~$0.17 估算，codex 没计价。1.6.1 打了 `lingtai:spec`；1.6.2 design 先写 `tickets/1/design.md`，cases agent 和实现者同时起，两个用例都用 `given: bookinstance`，日期是 2027 年，每本副本有自己的 `imprint`；1.6.3 写代码的 agent 自己跑了 `manage.py test`（47 个过）；1.6.4 `manage.py test` 绿，验收第一次红（10 分 43 秒，判官让重跑），第二次绿；review 提出“数量和列表两次查询可能不一致”，修一轮；修后的验收 0/2：`check: the page contains "2 of 3 copies available"` 读的是页面地址不是页面文字，判官判成 runner 的问题，票照常往下走（→ #1877）。同一轮的 `look:` 都答 YES，功能本身是好的。1.6.5 `tickets/1/` 有 `TICKET.md`、`design.md`、`cases.md`；**fork 上没有 draft PR**：团队项目的 draft 在灵台里（`lingtai pr` 的 *Next PR* 列着 #1），GitHub 上的 PR 要 `lingtai pr submit` 才开，这一行的期望写错了，已改

这张票加的东西，在 Express 版和 Django 版里原来都没有：书的详情页说**还有几本可借**。

正文存成 `/tmp/ticket-django.md`：

```markdown
| | |
|---|---|
| **Problem** | A book's page lists every copy with its status, so to know whether the book can be borrowed now a reader has to count the *Available* lines themselves. |
| **Want** | Above the list of copies, the book's page says how many of its copies are available, and when none is, when the first one on loan is due back. |
| **Fix** | Count the copies by status in the book's detail view and say it in the template, above the copies. |
| **Watch out** | A copy in maintenance or reserved is not available. The date said when none is available is the earliest `due_back` among the copies on loan, never today's date. |

## Use cases

### A book with some copies available says how many
A book with three copies, two available and one on loan, says *2 of 3 copies available* on its page, above the list of copies.

### A book with every copy on loan says when the first is back
A book with two copies, both on loan, one due back on 2027-02-01 and one on 2027-03-01, says *0 of 2 copies available* and *Next one back: February 1, 2027*.
```

```
gh issue create -R steven-zhc/django-locallibrary-tutorial --title "A book's page says how many of its copies are available, and when none is, when the first is back" --label feature --assignee steven-zhc --body-file /tmp/ticket-django.md
pnpm lingtai now django-locallibrary-tutorial --issue 1
```

（仓库里没有 `feature` 标签的话，先 `gh label create feature -R steven-zhc/django-locallibrary-tutorial`。）

| # | 时候 | 应该看到 |
|---|---|---|
| 1.6.1 | admit | 打 `spec`（有 `## Use cases`） |
| 1.6.2 | implement | cases agent 和实现者同时起；`tickets/1/cases.md` 里两个用例都有 `given:` 行，用 1.4 的种子造书和副本；日期用票里写的 2027 年，不用今天 |
| 1.6.3 | implement | 写代码的 agent 能跑 `manage.py test`（在沙箱里起 SQLite 不需要端口，应该不会像 Express 版那样被拦） |
| 1.6.4 | build | `manage.py test` 绿；`verify run` 起应用、每个用例前清库、跑种子链、再看页面；两个用例都绿 |
| 1.6.5 | review、落地 | 落地到个人分支；`tickets/1/` 有 `TICKET.md`、`design.md`、`cases.md`；`lingtai pr django-locallibrary-tutorial` 的 *Next PR* 列着 #1（GitHub 上的 draft PR 要 `lingtai pr submit` 才开，这次不开：fork 的 `main` 只放 MDN 的代码和种子） |

### 1.7 手工跑那张票的 cases

> **12-20 重跑** ✅ 2/2 · `7196120` 的分离 worktree 里 `lt verify run tickets/1/cases.md --env web`：77 秒，约 $0.07，退出码 0
>
> **✅ 2/2 绿 · 12-19** · 在 `c5ec83a`（studio，#1 的代码加上新契约的种子）的分离 worktree 里 `lt verify run tickets/1/cases.md --env web`：76 秒，约 $0.11，退出码 0。**UC1 绿**：三条 `given:` 只造了一本 *Foundation*，第二、三条的 `author`/`genre`/`book` 都是 `skipped (taken)`，只有 `bookinstance` took（#1878 生效，预检每次都跑）；点进去就是那本书，`check: the page contains "2 of 3 copies available"` 绿。**UC2 绿**：`0 of 2 copies available`、`Next one back: February 1, 2027` 都读到了；check 每步约 2 毫秒，读的是页面文字，不是地址，也不调模型（#1877 生效）。两个 `look:` 都 YES。**12-18**：🟡 跑完，0/2 红，两个都是灵台的问题 · 在 `285a901` 的分离 worktree 里 `lt verify run tickets/1/cases.md --env web`：起新应用、跑种子链、两个用例都跑到了，退出码 0（红了也是 0），约 $0.12、214 秒。UC1 红在第一次点击：列表里有**两本 *Foundation***——`author`、`book` 的 `taken-if` 只用 `os.environ[...]` 读参数，不认作“名字里带参数”，所以不做预检，第二条 `given:` 又造了一本书（→ #1878）；UC2 红在 `the page contains`，读的是地址（→ #1877）

在落地分支的一个分离 worktree 里：

```
cd /Volumes/Forge/workspace/django-locallibrary
git fetch && git worktree add --detach ../django-locallibrary-base origin/<个人分支>
cd ../django-locallibrary-base
lt verify run tickets/1/cases.md --env web
```

起全新的应用，每个用例前清库，跑种子链再看页面，退出码 0。看完 `cd .. && git -C django-locallibrary worktree remove ../django-locallibrary-base`。

---

## 第 1A 块：种子（#1697–#1699、#1703–#1705、#1754、#1757–#1760、#1808、#1815），在 **Studio** 上用 lingtai

种子的设计没变（0132 §12–§13）：一个种子只造**一种数据**（项目、票、attempt），这份数据处在什么状态是**参数**；`SEED.md` 开头用 `needs:` 写它要先有哪些种子的数据（`attempt` 要 `ticket`，`ticket` 要 `project`）。一条 `given: attempt <一句话>` 由代码顺着 `needs` 往上找到整条链，用一次模型调用把每个种子的参数一起定下，再从顶上往下跑：每个种子先用自己的参数跑 `taken-if`，已经有了就跳过，没有才造。上一层的数据不存在时种子不替它造，直接说先跑哪个。

**12-15 改了三件事**，都是 1A.3 跑出来的：

1. **种子造的是灵台自己会造的状态。** 以前 `project` 种子写的 recipe 说票存在项目自己的票表里（`tickets: db`），却没写 `repo.remote`；`ticket` 种子又按 GitHub 的方式直接往日志里写了一张 201 号票。这两样拼在一起是灵台永远造不出来的状态，看板的队列先说没有 `repo.remote`，补上以后又说 *source.tickets is db, but the log already has GitHub-numbered work items*。现在：
   - `project` 按 `lingtai add --local` 的样子注册：项目有自己的 git 检出（`main` 和 `lingtai-base`），它就是 `repo.remote`；
   - `ticket` 先在项目的票表里开票，再认领。票表**从 1 开始编号**，参数给的号不是下一个就拒绝，并说该用几号；
   - `pr-history` 每个 PR 落地的票也在票表里开，不再写 101、102。
2. **环境里有了投影的写入者。** 看板的列表读投影，投影只有拿着 conductor 锁的进程写（0100 §13）。环境以前只起看板，种子造的票只能直接敲地址看到，首页和项目页都是空的。现在 `start:` 是 `pnpm e2e:start`（`e2e/env/start.ts`）：看板，加一个 `lingtai daemon --no-conduct`，只写投影，不领票、不花钱，用的是这次运行自己的 `LINGTAI_HOME`。在页面上点一下追加的事件，它也会写进投影。两个进程任何一个退出，整组一起停。
3. **长参数不再让模型重打一遍，参数是环境变量。** 每个参数都是同名的环境变量，命令里写 `"$名字"`，灵台不改写命令（#1815 之后发现：770 个字符的证据被模型重打成 920 个，检查读到的是另一个值；12-15 LocalLibrary 又发现：灵台替换 `{param:x}` 时加的引号，写种子的 agent 每次都再套一层）。读种子时只看代码块和 `taken-if:`，写成 `{param:x}` 或把 `$x` 放进单引号的直接拒绝并说该怎么写。参数那次调用也改了：每个参数都要给值，句子没说的就编一个，只有“说了省略时怎样”的和二选一的另一个可以留空（#1815 落地后仍然留空了 `project`）。

`seed run` 在自己的 worktree 里跑，这个 worktree 从 `steven-zhc/studio` **推上去的样子**切出来（#1808）：种子、`e2e:start` 都读那里的，不读你的检出。所以这些改动要先到 `steven-zhc/studio`，1A.3 才看得到。

`seed run` 不领票、不拿项目锁、不往你的日志追加事件，可以和 Studio 的 daemon 同时跑。命令都带 `--project lingtai`，在 `~/workspace/lingtai` 里用 `pnpm lingtai`。

### 1A.1 准备

> **✅ 已测 · 12-15 · 通过**

| # | 做什么 | 应该看到 |
|---|---|---|
| 1A.1.1 | 12-15 的改动在 `steven-zhc/studio` 上：`git fetch origin steven-zhc/studio`，然后 `git show origin/steven-zhc/studio:package.json \| grep e2e:start` | 有 `"e2e:start": "node e2e/env/start.ts"`；`git show origin/steven-zhc/studio:e2e/seeds/ticket/SEED.md` 里 `number` 说“numbered from 1” |
| 1A.1.2 | 你跑 `pnpm lingtai` 的检出要有新的参数调用（`packages/verify/src/seed-loop.ts`）：在 `steven-zhc/studio` 的检出里走下面几步，或者等它合进 `main` 再 `git pull` | `grep -c 'write "\$name"' packages/verify/src/seed-loop.ts` 不是 0 |
| 1A.1.3 | recipe 的环境：`grep -n "start:" ~/.lingtai/lingtai/recipe.yml`（12-15 已改，备份 `recipe.yml.bak-20261215-pre-e2e-start`） | `start: pnpm e2e:start`；`pnpm lingtai status lingtai` 不是 `INVALID` |
| 1A.1.4 | daemon 跑的是新代码（`pnpm lingtai doctor` 不说落后） | 1A.5 里 `verify` 跑的种子链在 daemon 的代码里；1A.3 不需要 |

> 1A.1.3 先于 1A.1.1 改了 recipe：改动到 `steven-zhc/studio` 之前，daemon 手上的票走到验收时，worktree 里没有 `e2e:start`，环境起不来。所以改动要尽快推上去。

### 1A.2 看种子：`seed list`、`seed show`（#1754、#1757）

> **12-20 重跑** ✅ · 表头 *steven-zhc/studio at b7c57826, as pushed (--here reads this checkout)*（#1889）；`show ticket`、`show attempt` 照旧
>
> **✅ 通过 · 12-18** · `list` 现在六个种子（多了 `landing`、`wait`）；`show ticket` 说票从 1 开始编号；`show attempt` 的 `until`/`red` 写着二选一，`taken-if` 是元数据里的一行。拒绝的情况没试

```
pnpm lingtai seed list --project lingtai
pnpm lingtai seed show ticket --project lingtai
pnpm lingtai seed show attempt --project lingtai
```

应该看到：

- `list`：四个种子，每个一行名字，下面是说明、`needs: …` 和每个参数一行；被拒的目录单独列出来，标 ✗，写着原因；
- `show ticket`：`needs: [project]`；`number` 说票**从 1 开始、按开票顺序编号**，第一张是 1；
- `show attempt`：`needs: [ticket]`，参数有 `project`、`ticket`、`until`、`red`、`evidence`、`worktree`；`red` 说是“代替 until”；正文最后一行是 `taken-if:`，里面用 `"$project"` 这样的环境变量。

想看拒绝：在一个临时检出里把某个种子的 `needs` 写成不存在的名字、或者两个种子互相 need，`seed list` 应该把它列为被拒，说清原因。**试完还原。**

### 1A.3 一句话跑一条链，在看板上看到它（#1697–#1699、#1703、#1704、#1758、#1808、#1815）

> **12-20 重跑** ✅ · project → ticket → attempt 都 took，`red=build`、`until` 空；证明长度还是不准（要 600 给了 1390，已知待定）
>
> **✅ 已测 · 12-15 · 通过**

```
pnpm lingtai seed run "a team project whose ticket's attempt went red at build, with an evidence line of 600 characters and no spaces" --project lingtai
```

它**不碰**你的数据：环境在 `{run:dir}` 里起，`LINGTAI_HOME` 是临时目录，不是 `~/.lingtai`。Ctrl+C 后整个临时目录删掉（加 `--keep` 才留下）。

命令行里应该看到：

- 先打印切出来的 worktree，再说选了哪个种子、为什么（应该是最低的 `attempt`），花一次小模型调用；
- `chain: project → ticket → attempt`，然后每个种子一行 `params <种子>: k="v", …`：
  - `project` 有名字（比如 `demo`），不是空的；
  - `ticket` 的 `number` 是 `"1"`，`attempt` 的 `ticket` 也是 `"1"`；
  - `red="build"`，`until=""`，两个不会同时有值；
  - `evidence` 是一长串没有空格的字符。长度模型数不准（12-15 两次是 770 和 970），差多少记一笔，不算失败；
- 环境起来时有两段输出：看板的 `Ready`，和 daemon 的 `daemon up — 4 projection(s)`、`projections only — no work will be taken and no question answered`；
- 从顶上往下，每个种子 `took`（全新的环境，看不到 `skipped (taken)`）。attempt 那条命令里证据已经是加了引号的原值，不是模型重打的；
- 每条命令、输出尾巴、退出码都打印出来；最后一行 `open: http://127.0.0.1:<端口>`。

打开那个地址，应该看到（这一步 12-15 之前是空的）：

| # | 页面 | 应该看到 |
|---|---|---|
| 1A.3.1 | 首页 | 有这个项目；Running 里是 `#1`，标题是参数里的那个 |
| 1A.3.2 | `/p/<项目>/ticket` | Queued 是 0，**没有**红色的 *the queue could not be listed*；Running 里是 `#1 · feature` |
| 1A.3.3 | 点进 #1 | build 那一行是红的，证据那一行很长（溢出就是 #1740 要修的样子）；admit 那一行是一条很长的 worktree 路径 |
| 1A.3.4 | 你自己 `:17820` 上的看板 | 没有这个项目，不受影响 |

Ctrl+C 之后环境停掉（看板和 daemon 一起）、worktree 和临时目录删掉，最后打印这次花了多少钱。颜色同 1.1（#1726）。

再试几次：

- 一句只要项目的话（"an empty team project"）：选 `project`，链只有一个；首页有这个项目，Running 是空的；
- 一句要 PR 历史的话（"a team project that already has a merged PR"）：选 `pr-history`，链是 `chain: project → pr-history`；PR 页有一个 merged 的 PR，它落地的票号是 1；
- 指定名字，不调模型选种子：`pnpm lingtai seed run "<一句话>" --name attempt --project lingtai`，没有“选种子”那一步，参数照样由一次模型调用定。

**跳过**要在一个用例里有两条 `given:` 时才看得到：同一个项目上的第二个 attempt，`project` 应该是 skipped，第二张票是 `2`（票表给的下一个号），再造它的 attempt；换一个项目名，从 1 重新编号。拿 1A.5 里 #1740 的 cases 看，或者自己写一个两条 `given:` 的 cases 文件，用 `pnpm lingtai verify run <cases 文件> --env web --project lingtai` 跑，`seeds.log` 里有每条命令。

### 1A.4 让 agent 写种子（#1705、#1760，会花一次 agent 的钱）

> **✅ 已测 · 12-17 · 通过**

write-seed 技能先找造**同一种数据**的种子，给它加参数；只有没人造的新**一种**数据才写新种子，并写好 `needs`。所以拿一句“已有种子换个状态”的话试：

```
pnpm lingtai seed write "an attempt that waits at proposed after a person approved it past two review findings" --project lingtai
```

应该看到：

- 在 `seed/<名字>` 分支、灵台自己的 worktree 里改，每轮写完都自己试一次，直到 took 或预算用完；
- 改的是 `e2e/seeds/attempt/`（加一个参数，比如人批准过、带几条发现），**没有**新建种子目录；新加的事件要是灵台自己会写的（和 12-15 的教训一样：不能拼出灵台造不出来的状态）；
- 打印 diff、took / not taken、花费，分支推上去了；
- `~/workspace/lingtai` 一个文件都没动；
- 这时 `seed show attempt` 读的是你自己的检出，新参数还在 `seed/<名字>` 分支上，所以**仍然只显示原来的参数**，这是对的；`seed merge` 合进 `steven-zhc/studio`、你的检出拿到之后才看得到。

然后二选一：

- 要它：`pnpm lingtai seed merge <名字> --project lingtai`，合进 `steven-zhc/studio`，删掉分支和 worktree；
- 不要：`pnpm lingtai seed drop <名字> --project lingtai`，分支和 worktree 都没了。

### 1A.5 #1740 用种子走一次

> **✅ 已测 · 12-17 · 通过**

#1740（attempt 卡片里步骤行溢出）在 design 被问住过，因为当时没有能造出带步骤行的 attempt 的种子。1A.3 过了、daemon 重启到新代码（1A.1.4）之后：

```
pnpm lingtai start-new-attempt lingtai --issue 1740
pnpm lingtai now lingtai --issue 1740
```

`attempt` 种子造得出它要的样子：`--until review` 的一张等在 proposed，`--red build --evidence <600 个没有空格的字符>` 的一张 build 红了，`--worktree` 给 admit 行一个很长的路径。两张票在同一个项目里，号是 1 和 2。

应该看到：implement 时 cases agent 写的 cases 用 `given: attempt …` 引这个种子，窄窗口的用例写成 `do: open … at W×H`；build 时 `verify run` 起看板和只写投影的 daemon、跑种子链、截图，修之前步骤行溢出、修之后不溢出。

> **不在这次验收里**：拿一个不是灵台的项目演示种子和验收。灵台验收灵台自己，读的人分不清哪个是被测的应用。12-15 选了 MDN 的 [express-locallibrary-tutorial](https://github.com/mdn/express-locallibrary-tutorial)（作者 → 书 → 馆藏副本，副本有借出、可借等状态；`npm run demo` 起一个内存里的 MongoDB 并填好示例数据），clone 在 `/Volumes/Forge/workspace/express-locallibrary-tutorial`，作为本地项目（`lingtai add --local`）用。0.17.0 之后做。

---

## 第 1B 块：在 Studio 上拿 LocalLibrary 从头走一遍（第 1 块 + 第 1A 块）

> **12-18 起**：本块里的本地项目 `locallibrary`（直接 clone 自 MDN 官方仓库）已经删掉，整个检出打包在 `/Volumes/Forge/lingtai-removed/locallibrary-20261218/`。它在 `lingtai-base` 上做好的种子、`write-seed` 技能和 cases 示例搬进了你的 fork `steven-zhc/express-locallibrary-tutorial` 的 `main`（`e2f44c4`），灵台里对应的项目是 `express-locallibrary-tutorial`，recipe 和原来的一致。再走这一块时用这个项目和 `/Volumes/Forge/workspace/express-locallibrary-tutorial`，下面写的 `locallibrary` 路径照此替换。

第 1 块在 chapter-garden 上走，它没有数据，所以不写种子；第 1A 块在灵台自己身上走，被测的应用和测它的工具是同一个，读的人分不清。这一块换一个真的、小的应用，把两块连起来走一次：注册项目 → 起草环境 → 写种子 → 接上验收 → 开一张带用例的票 → 看它从 admit 走到落地，cases 里用种子造数据。

应用是 MDN 的 [express-locallibrary-tutorial](https://github.com/mdn/express-locallibrary-tutorial)（CC0，Node 24 + Express 5 + Pug + MongoDB）：作者 → 书 → 馆藏副本（`BookInstance`），副本有状态 `Available` / `Maintenance` / `Loaned` / `Reserved` 和归还日期（`models/bookinstance.js`）。`npm run demo` 起一个内存里的 MongoDB，用 `populatedb.js` 填好示例数据（7 本书、11 个副本、5 个可借），不用装 MongoDB。

它作为**本地项目**注册（`lingtai add --local`，0104 §15）：检出自己就是 remote，票在灵台的票表里（`source.tickets: db`），不需要 GitHub。**team 模式**：灵台只往检出里的 `lingtai-base` 分支落地，你的 `main` 和工作区它不碰；`lingtai-base` 进 `main` 走你提交的 PR（本地项目的 PR 是一个推好的分支加一段打印出来的说明）。**落地分支用默认的 `lingtai-base`，不要改成你正检出着的分支**（比如 `--land main`）：git 拒绝往一个普通仓库正检出着的分支推送，`seed merge` 和票的落地都会停下（2026-12-15 Claude 试走时传了 `--land main` 踩到，`add` 没拦）。solo 和 team 都默认落地 `lingtai-base`，区别只是 `lingtai-base` 进 `main` 是你自己合（solo）还是走 PR（team）；这里用 team，多走一段 PR。

所以本块里有两个分支要分清：你检出的 `main`（你自己的提交，比如 `verify init` 写的文件），和 `lingtai-base`（种子、票的落地）。`seed write`、`seed run` 和票都从 `lingtai-base` 切；`seed list`、`seed show` 读的是**当前检出**。

下面的命令里 `lt` 是 `node /Volumes/Forge/workspace/lingtai/apps/cli/src/entry.ts`：`verify` 和 `seed` 在**当前目录**的 git 根里起应用，`pnpm lingtai` 会先切到灵台的目录，起错应用。fish 里先跑一次 `alias lt 'node /Volumes/Forge/workspace/lingtai/apps/cli/src/entry.ts'`。项目名是目录名，下面是 `locallibrary`。

### 1B.1 准备

> **12-20 重跑** ✅ · MDN 原版新克隆 `express-rerun`（`c58e408`），本地项目：7 本书、11 本副本、5 本可借
>
> **✅ 已测 · 12-17 · 通过**

| # | 做什么 | 应该看到 |
|---|---|---|
| 1B.1.1 | `git clone https://github.com/mdn/express-locallibrary-tutorial /Volumes/Forge/workspace/locallibrary && cd /Volumes/Forge/workspace/locallibrary && npm ci` | 装完没有报错 |
| 1B.1.2 | `PORT=3100 npm run demo`，打开 http://localhost:3100/catalog，看完 Ctrl+C | 首页统计 7 本书、11 个副本、5 个可借；副本列表里每个副本有状态，借出和维修的带 *Due:* 日期 |
| 1B.1.3 | `pnpm lingtai doctor`（在灵台目录） | daemon 不落后，跑的代码包含 `b54947753`（12-15 的种子修改和本地项目的 `start-new-attempt`） |

示例数据每次启动都一样，只有两样会变：没写归还日期的副本取**启动当天**（`Date.now`），网址里的 ID 每次随机。所以用例不能写死日期和详情页网址，要点链接进去。

### 1B.2 注册项目

> **12-20 重跑** ✅ · 带参数 `add`，试构建 ✓ 8 秒，`lingtai-base` 建好
>
> **✅ 已测 · 12-17 · 通过**

```
pnpm lingtai add --local /Volumes/Forge/workspace/locallibrary
```

向导里回答：票只能在票表（本地项目只有 `db`），模式 **team**（默认），个人分支用默认的 `lingtai-base`，准备工作区 `npm ci`，build 检查 `npm test`，试构建 **yes**。不想答向导的话，同样的回答是 `--tickets db --mode team --install "npm ci" --build "npm test" --check-build yes --defaults`。

应该看到：
- 试构建在一个临时 worktree 里跑 `npm ci` 和 `npm test`，通过（测试自己用内存 MongoDB），十秒左右；
- 最后打印项目卡片：步骤、检查、落地到 `lingtai-base`。卡片的下一步提到 `verify init`（#1817）；
- `pnpm lingtai status locallibrary` 有这个项目，Queued 是 0；
- `~/.lingtai/locallibrary/recipe.yml` 里 `repo.remote` 是这个检出，`source.tickets: db`，`mode: team`，`branch.main: main`，`branch.personal: lingtai-base`；
- 检出里有 `lingtai-base` 分支（`git branch`），从 `main` 建；没有的话记一条发现，先 `git branch lingtai-base main` 再往下走。

### 1B.3 起草环境：`verify init`

> **12-20 重跑** ✅ · `PORT={port:web}`、`MONGOMS_DOWNLOAD_DIR`、`npm run demo`，不要 reset（对）；`genre.mjs` 用 node 证明（#1888），落地 `52b3fac`，$0.36。原版没有 `RATE_LIMIT=off`，`verify init` 也没加，见 1B.6
>
> **✅ 已测 · 12-17 · 通过**

```
cd /Volumes/Forge/workspace/locallibrary
lt verify init --name web --project locallibrary
```

应该看到（同 1.1）：agent 只读仓库，起草 `verify.environments.web`，灵台真的起一次直到 `ready` 应答，打印草稿和每次尝试，问 yes / no。回答 **yes**（默认是 No，要把光标移到 Yes；这一问要终端，脚本里跑不了）。

- 草稿：`start` 是 `node demo.js` 或 `npm run demo`，`env` 里 `PORT: "{port:web}"`，`ready` 是 `/catalog`，`setup: npm ci`。第一稿就应该起来；
- **没有 `reset`，这是对的**：每个用例之前，有 `reset` 跑 `reset`，没有就把整个环境重启一遍（`apps/cli/src/verify.ts:229-232`），内存 MongoDB 跟着重来，每个用例都从示例数据开始；
- **示例种子**：按数据种类起名（比如 `genre`，不是环境名 `web`），用应用自己的表单接口造数据（`curl` 发 `POST /catalog/genre/create`），不碰 MongoDB，所以内存库地址随机也没关系；命令里参数写成 `"$name"`（双引号里的环境变量），**第一次就 took**。种子只能用 `curl` 经沙箱的代理访问应用；种子里 `node` 自己发请求会被沙箱拒绝（`EPERM`）；
- recipe 里写进 `verify.environments.web`（另存一份 `recipe.yml.<时间>.bak`）；`e2e/seeds/<名字>/SEED.md`、`.claude/skills/write-seed/SKILL.md`、`e2e/example.md` 三个文件由 `verify init` **自己提交到 `lingtai-base` 并推上去**，你的 `main` 不动。看：`git log --oneline -1 lingtai-base` 是这次的提交，`git ls-tree -r --name-only lingtai-base e2e .claude` 有这三个文件。不用再手动提交和推送（12-15 试走时要，12-17 已经不用）。

被打断的 `verify init`（比如 Ctrl+C 在确认那一问）可能留下种子的认领锁 `locks/seed/<项目>/verify-init*.lock`，下一次 init 会说有人占着。现在要手动删掉，#1838 修。

### 1B.4 写种子：`seed write`（每个大约 $0.2）

> **12-20 重跑** ✅ · `author`、`book` 第一轮；`bookinstance` 被发回两次（YAML 坏了；证明时日期被改坏），每次都打印 `sent back` 原因，第三轮证明。`seed run`：author skipped（taken），book、bookinstance took
>
> **✅ 已测 · 12-17 · 通过**

这个应用的数据一种一个种子：`author`、`book`（needs author）、`bookinstance`（needs book），状态和归还日期是 `bookinstance` 的参数。**先写上游，再写下游**：种子的 `needs` 必须指向已经有的种子。先写下游的话，`seed write` 第一轮就停，说 `bookinstance needs book, which has no seed yet — write that one first`，这是对的，不是失败。

```
lt seed write "an author with a given first and family name" --project locallibrary
lt seed merge author --project locallibrary
lt seed write "a book with a given title by a given author" --project locallibrary
lt seed merge book --project locallibrary
lt seed write "a copy of a book that is on loan and due back on a given date" --project locallibrary
lt seed merge bookinstance --project locallibrary
```

每个 `seed write` 应该看到：
- 在 `seed/<名字>` 分支、灵台自己的 worktree 里写，`cut from lingtai-base`，每轮自己试一次 `seed run`，一般第一轮就 took；没 took 的轮，下一轮前打印 `sent back: <原因>`，同一个原因连着两次就停；
- `SEED.md` 的 `needs` 指向上游（`book` 写 `needs: [author]`），名字、书名、日期是参数，不是名字的一部分；
- 造数据用应用自己的表单接口（`curl` 发 `POST /catalog/<种类>/create`），下游先在列表页上查到上游的 id，查不到就 `exit 2` 并说是哪个上游没有；
- 试跑时的链：`chain: author → book`、`chain: author → book → bookinstance`，每一环 took。

`seed merge` 应该：`merged seed/<名字> into lingtai-base and removed the branch and its worktrees`。种子在 `lingtai-base` 上，不在你检出的 `main` 上，所以看它们用：

```
git ls-tree -r --name-only lingtai-base e2e/seeds
lt seed run "a copy of The Name of the Wind by Patrick Rothfuss on loan, due back 2027-01-15" --project locallibrary
```

`seed run` 应该：从 `lingtai-base` 切 worktree 起一个全新的应用；链是 `chain: author → book → bookinstance`；示例数据里**已经有** Patrick Rothfuss，所以 author 是 `skipped (taken)`；书名示例数据里的写法不同（带丛书后缀），book 和 bookinstance 是 took；最后给一个地址，打开 `/catalog/bookinstances` 能看到这本书的一个副本 *Loaned*，*Due: Jan 15, 2027*。看完 Ctrl+C。

`lt seed list --project locallibrary` 在你的检出（`main`）上跑时**列不出**这几个种子，它读的是当前检出：已知，记一条发现。

### 1B.5 接上验收

> **12-20 重跑** ✅ · recipe 有效
>
> **✅ 已测 · 12-17 · 通过**

备份 `~/.lingtai/locallibrary/recipe.yml`，`steps:` 下：

```yaml
  design:
    - name: shape it
      agent: claude-code
      prompt: ""
    - name: keep the note
      ticket: tickets/{{issue}}
  implement:
    - name: write the change
      agent: claude-code
      prompt: ""
    - name: cases
      acceptance: claude-code
  build:
    - name: test
      run: npm test
    - name: acceptance
      verify: web
```

（`implement` 和 `build` 是原来就有的，各加最后一项。）再加 1C.1 的判官，验收红了不停下等人：

```yaml
  proposed:
    - name: each red acceptance line is the code's, the cases', the tooling's or a flake
      judge: claude-code
      model: claude-sonnet-5-5
      when: acceptance-red
```

`pnpm lingtai status locallibrary` 不是 `INVALID`。daemon 读 recipe 用不着重启。

> **#1843 落地之前**：build 的 `run:` 在沙箱里跑，`npm test` 起不了内存 MongoDB（见 1B.6.4），这张票过不了 build。12-17 试过让测试用一个预先放好的 mongod（`MONGOMS_SYSTEM_BINARY=…`，放在状态目录外面，因为沙箱不让读状态目录），还是起不来：沙箱不让它监听本地端口。所以要等 #1843（项目自己的命令都在沙箱外跑，ADR 0127 §15）落地、重启 daemon，再把 `run:` 改回 `npm test`。

### 1B.6 开一张票，看它走完（会花一张票的钱，试走时两次 attempt 一共约 $1）

> **12-20 重跑** ✅ 落地（operator approve）· 本地票 #1 落到 `lingtai-base` 的 `1693715`：operator 放过 build 的锁错误后 approve。第 1 次：照预期 `missing-seed`（要一本 *Available* 副本）；`seed write` 给已有的 `bookinstance` 加了状态参数（没新开种子），证明并合进，$0.21；`start-new-attempt`。第 2 次：`npm test` 3 秒绿 → 验收 0/2 红，判官（$0.12）判第 4 行工具（`bookinstance` 的 `taken-if` 读的正是这张票改的列表页，*run made the data, but taken-if says it is not there*）、第 16 行偶发（应用限流 429）；灵台自动开了本地 #2 `fix(seed): …`（hold，#1883 生效）→ 带着放行的行重跑 → **build 从 `test` 重新跑，19 秒红**：mongodb-memory-server *Cannot unlock file …/7.0.24.lock*，紧跟在验收应用（同一个 `~/.cache`）停下之后。修复两轮都说代码没东西可改；修复 agent 里 `lingtai-hook run test` 没有任何输出；失败那次 build 的输出哪里都没存。手工在 `main` 上 `npm test` 连跑 3 次都绿
>
> **✅ 落地 · 12-19 · fork 上的 #1 第 3 次 attempt，25 分钟，$2.68 + ~$0.65 估算（codex 的 review 按 token 估）** · 12-18 停在 implement 的原因：cases agent 两次把检查写成 `the line of "X" contains the word "Overdue" = "yes"` 这种格式（第 9、10、18、19 行），格式检查不认，没提交。`start-new-attempt` + `now` 后 16:43 取票：1B.6.1 不再 `missing-seed`（`bookinstance` 有 `status` 参数）；1B.6.4 写代码的 agent 还是起不了 MongoDB，先提交再请灵台在沙箱外跑（#1848），build 的 `npm test` 绿；1B.6.5 cases 第一次就过了格式检查，`given: bookinstance` 用 2020 和 2099 的固定日期；第一次验收红，判官把 8 行里 7 行判给 cases（检查落在整张列表上，示例数据的副本也在里面）、1 行判给代码（今天到期的副本被标成 Overdue），cases 重写后验收绿；之后 review 两轮（时区和空的归还日期），中间一轮验收红在 `given:`：实现者给 `<a>` 加了 class，`bookinstance` 种子的 `taken-if` 用正则读列表（`e2e/seeds/bookinstance/taken.mjs:17`），读不到刚造的副本，下一轮实现者把 class 去掉迁就种子；1B.6.6 每个种子 took 或 skipped；1B.6.7 17:08 落地到 `lingtai-base` 的 `413e4b9`，`tickets/1/` 有 `TICKET.md`、`design.md`、`cases.md`，`main` 没动（`2e1d2b4`）。**12-17/18**：落地（#1843 之后 build 在沙箱外跑，`npm test` 绿；4 次 attempt，约 $3.9 加 2 次没计价的运行；#1 落地到 `lingtai-base` 的 `284dbcd`）

票的正文存成一个文件，比如 `/tmp/ticket.md`：

```markdown
| | |
|---|---|
| **Problem** | The copy list (`/catalog/bookinstances`) shows copies in database order, so a copy that should have come back weeks ago looks the same as one due next month. |
| **Want** | Copies on loan come first, earliest due date first; a copy past its due date is red and says *Overdue*. |
| **Fix** | Sort in the list's controller (on loan before the rest, then by `due_back`), and mark an overdue copy in the list's view. |
| **Watch out** | "Overdue" is decided against today's date when the page is rendered, never a date written into the code. |

## Use cases

### An overdue copy is first, red, and says Overdue
With two copies of one book on loan, one due back next week and one that was due last month, the copy list shows the one due last month first. Its line is red and says *Overdue*; the one due next week is below it, not red, and does not say *Overdue*.

### A copy that is not on loan shows no due date
A copy that is *Available* is listed after the copies on loan, is not red, and shows no due date.
```

```
lt ticket new --project locallibrary --title "The copy list puts loaned copies first by due date and marks the overdue ones" --label feature --body - < /tmp/ticket.md
pnpm lingtai now locallibrary --issue 1
```

> **#1834 落地之前**：cases 的格式检查读不了一句里带否定或“并且”的检查（比如“不是红的，也不显示 *Overdue*”），会停下。12-17 的绕法是在票的正文末尾加一段（`ticket edit` 会打开编辑器）：
>
> ```
> ## How the checks are written (operator, 2026-12-17)
> Write every check as one positive statement about one thing: never a negative such as "does not say" or "is not red", and never two checks joined by "and" on one line. For the copy that is not overdue, check that its line says Loaned and shows its due date. For the Available copy, check that its line says Available. Leave the absence of Overdue and of red on those lines to a look: line.
> ```
>
> 停下以后 `start-new-attempt --into-body` 被拒（`not-offered`，#1835 修），所以是先用 `ticket edit` 改正文，再不带 `--into-body` 地 `start-new-attempt`。

`now` 之后一两分钟内 daemon 取票。按 1.5 的表看（admit 打 `spec`、design、implement 时 cases agent 同时起、build 时在浏览器里跑、review、落地）。和 chapter-garden 不同的地方：

| # | 时候 | 应该看到 |
|---|---|---|
| 1B.6.1 | 第一次 implement | **cases agent 答 `missing-seed`**：第二个用例要一个 *Available* 的副本，1B.4 的 `bookinstance` 只造借出的。票停下等人（`waiting for you: … start-new-attempt`），这是设计的路，不是失败 |
| 1B.6.2 | 补种子 | `lt seed write "a copy of a book that is available to borrow" --project locallibrary`：agent 不新建种子，而是给 `bookinstance` 加一个 `status` 参数（一种数据一个种子），took；`lt seed merge bookinstance --project locallibrary` |
| 1B.6.3 | 再来一次 | `pnpm lingtai start-new-attempt locallibrary --issue 1 --into-body "The bookinstance seed now takes a status param, so an available copy can be made."`，再 `pnpm lingtai now locallibrary --issue 1`。打印 `✓ new attempt queued`（12-15 之前本地项目在这里报 `no owner recorded`） |
| 1B.6.4 | implement、build | 写代码的 agent **跑不了 `npm test`**：测试要起内存 MongoDB 监听本地端口，agent 的沙箱不让，它会说没跑测试就提交（#1848 落地后，agent 可以请灵台在沙箱外跑 recipe 里声明的命令）。**`build` 的 `npm test` 现在也在沙箱里跑**（12-17 发现，原来这里写的“沙箱外”不对）：下载 mongod 被拒（403）、写 `~/.cache` 被拒（`EPERM`）、读状态目录被拒、监听本地端口被拒，build 红。base 也是红的，灵台自动开一张 `fix(base)` 票（12-17 是 locallibrary #2），这张票等 base 变绿。#1843 落地、重启以后 build 在沙箱外跑，这一步应该看到 build 绿 |
| 1B.6.5 | implement | `tickets/1/cases.md` 里有 `given: bookinstance` 行，日期是远离今天的固定日期（比如 2020 年过期、2099 年到期）或相对今天的，不是写死今天。12-15 和 12-17 都**停在这里**：用例里有“不是红的、不显示 *Overdue*”，cases agent 把它写成一句，格式检查读不了，票等人。#1834 之前按上面的绕法写成正面的检查（12-17 这样绕过去，cases 通过）；#1834 之后一句人话可以拆成几步，加了 `!=` |
| 1B.6.6 | build | `verify run` 起应用、跑种子链、再跑页面；`seeds.log` 里每个种子 took 或 skipped；失败的话截图里能看出是数据没造出来还是页面不对 |
| 1B.6.7 | 落地 | `git log --oneline lingtai-base` 有这次的合并提交；`git ls-tree -r --name-only lingtai-base tickets/1` 有 `TICKET.md`、`design.md`、`cases.md`。你的 `main` 不动 |

为什么停、在哪一步停，看任务页 `/p/locallibrary/ticket/1`：run 日志里 cases 只写 `failed`，原因只在任务页上。

### 1B.7 手工跑那张票的 cases

> **12-20 重跑** 🟡 0/2 红，都是项目种子的问题 · `1693715` 的分离 worktree，37 秒，退出码 1（红时是 1，12-18 记的 0 不对）。UC1：`bookinstance` 造出了副本，`taken-if` 却说列表里没有（它读的正是这张票改了排序的列表页）；UC2：种子撞应用限流 429。都已由灵台记成本地 #2 `fix(seed): …`（hold）；MDN 原版没有 `RATE_LIMIT=off`
>
> **✅ 2/2 绿 · 12-19** · 在 `413e4b9` 的分离 worktree 里 `npm ci` 后 `lt verify run tickets/1/cases.md --env web`：69 秒，约 $0.10，退出码 0。四条 `given:` 都 took（示例数据里有 Isaac Asimov，`author` 每次 skipped；同一个用例里第二条的 `book` 也 skipped），`seeds.log` 里没有一个 429，RATE_LIMIT=off 生效。UC1 的过期副本在第一行、说 *Overdue*、看着是红的，*Upcoming Copy* 不红也不说 *Overdue*；UC2 的 *Available* 副本不红、不显示 *Due:*。**12-18**：🟡 测了一半 · `--env` 跑了 `given:`（#1839 生效）；UC1 通过，UC2 红：种子的 `taken-if` 用 `curl` 查应用，被应用自带的限流挡回 HTTP 429

`lingtai-base` 不能检出在你的检出里（检出着的话灵台落地会停下），所以开一个分离的 worktree：

```
cd /Volumes/Forge/workspace/locallibrary
git worktree add --detach ../locallibrary-base lingtai-base
cd ../locallibrary-base && npm ci
lt verify run tickets/1/cases.md --env web --project locallibrary
```

同 1.6：起全新的应用，每个用例从干净的环境开始，先跑种子链再跑页面，退出码 0。

> **#1839 落地之前**：手工的 `verify run` **不跑 `given:`**，有 `given:` 的用例报 *no seed declared*。先用 `lt seed run "<那条 given: 的话>" --project locallibrary` 造好数据，记下它最后打印的地址，再 `lt verify run tickets/1/cases.md --base <地址> --project locallibrary`。#1839 之后 `--env` 会自己跑种子。`npm run demo` 打开副本列表，过期的标红。看完 `cd .. && git -C locallibrary worktree remove ../locallibrary-base`。

---

## 第 1C 块：验收红了以后的新流程，拿三张留着的票试（#1825–#1830），在 **Studio** 上用 lingtai

12-16 定的：单元测试红了按规则处理；验收（e2e）红了，由 AI 判官逐行判成**代码**、**用例**、**工具**或**偶发**四种（0108、0132）。判给工具的，自动开一张 hold 的 bug 票，attempt 照常落地（#1826）。agent 不认判给自己的那一行，判官再裁一次；第二次还不认才交给人（#1827）。design 的 `seeds:` 里点了名的种子，implementer 可以改（#1828）。

#1823、#1740、#1821 三张票是**故意留着**等这一块的，之前不要对它们 `start-new-attempt` 或 `redo-step`。

### 1C.1 准备

> **✅ 已测 · 12-17 · 通过**

1. #1825–#1830、#1733、#1734 都已落地到 `steven-zhc/studio`（`lingtai status lingtai` 里没有它们在跑或排队）。
2. 重启 daemon 到新代码（不要在 Claude 的 shell 里用 `lingtai restart`）：`pnpm lingtai shutdown "picking up #1825–#1830"`，等 `pgrep -f 'lingtai (start|daemon)'` 没有输出，再用 `nohup` 在它自己的进程组里 `pnpm lingtai start`。**先重启，再改 recipe**（见 1.4）。
3. 两个 recipe 的 `proposed:` 都加上判官：`/Volumes/Forge/lingtai/lingtai/recipe.yml` 和 LocalLibrary 的 recipe，先各备份一份：
   ```yaml
   proposed:
     - judge: claude-code
       model: claude-sonnet-5-5
       when: acceptance-red
   ```
4. `lingtai status` 不报 recipe 无效，队列列得出来。

### 1C.2 按这个顺序试，一张落地或停下了再开下一张

> **✅ 已测 · 12-17 · 通过（#1821 手工落地，见记录）**

| 步骤 | 票 | 试的是什么 | 应该看到 |
|---|---|---|---|
| 1C.2.1 | #1823（种子的参数可选 `name?:` / 二选一 `one-of:`） | #1828：票本身就是改种子的 | design 的 `design.md` 写了 `seeds: [pr-history, ticket, attempt]`；implementer 改这三个种子不再被拒（上次就是因为改了 `verify.seeds` 下的文件判 `AgentFailed`）；review 的 diff 里种子改动还在 |
| 1C.2.2 | #1740（attempt 卡片里步骤行溢出） | 判官逐行判红（#1825），种子造数据（同 1A.5） | cases 用 `given: attempt …` 引种子；红了的话 `/p/lingtai/ticket/1740` 上每一行有判官的归类；判给工具的自动开出一张 hold 的 bug 票，attempt 继续走 |
| 1C.2.3 | #1821（`do:` 能滚动、能跟进新开的标签页） | agent 不认判给自己的行（#1827） | 上次 implementer 修了 4 行里的 2 行，另 2 行说是用例错了。这次判官先判；agent 不认，判官再裁一次；第二次还不认才到“等你处理”。新标签页的修复要在真浏览器里过 |

每张开始：

```
pnpm lingtai start-new-attempt lingtai --issue <n>
pnpm lingtai now lingtai --issue <n>
```

看到的不一样，记下步骤号、票号和任务页上的原话，写进本文末的记录。

### 1C.3 然后从头再走第 1B 块

> **🟡 测了一半 · 12-17 · 到 1B.6**

三张都过了以后，LocalLibrary 从 1B.1 重新走一遍，重点看 1B.3、1B.6、1B.7：这次验收红了有判官，不该再停在等人。走完，`steven-zhc/studio` 向 `main` 提 PR。

---

## 第 2 块：任务页重做（#1652–#1656）

> **12-20 重跑** ✅ · express-rerun #1：没有 *Ticket*/*Sandbox* 标签页，有 attempt 步进器；没见过的 #99 说 *Not in Lingtai yet*，不是 404

> **✅ 通过 · 12-18** · 在 lingtai 的 #1852（两次 attempt）、#1861、#1872 上看：两栏；没有标签页；`← Attempt 2 of 2 →` 和按结果着色的小圆片；步骤行、action 小圆片、最后一行记录；Discussion 占位 *ask about attempt 2…*；没进日志的 #1872 说 *not in Lingtai’s log yet*，不是 404。开发版控制台有一个 React 重复 key 的报错

打开一张有两次 attempt 的票的任务页，比如 http://localhost:17820/p/lingtai/ticket/1852（`next dev` 用 localhost，127.0.0.1 拿不到页面的 chunk）。

| # | 看什么 | 应该看到 |
|---|---|---|
| 2.1 | 整体布局 | 两栏：左边是 attempt；右边是票、数字、现在在哪、Discussion |
| 2.2 | 标签页 | 没有 *Ticket* 和 *Sandbox* 两个标签页了；整张票和事件在右栏展开，沙箱在 attempt 的 Recipe 下面 |
| 2.3 | 选 attempt | `← Attempt N of M →` 的步进器，每次 attempt 一个小圆片，颜色按结果 |
| 2.4 | 一次 attempt | 第一行说这次是什么；每个步骤一行，里面的 action 是小圆片；最后一行是记录 |
| 2.5 | Discussion | 输入框的占位文字写着它问的是步进器当前那次 attempt |
| 2.6 | 没见过的票 | 打开一个日志里还没有的票号，页面说“灵台还没见过它”，不是 404（#1620） |

---

## 第 3 块：PR 的 CI 红了，自动处理（#1609–#1611、#1632–#1637、#1730） — **通过**

> **✅ 已测 · 12-15 · 通过**

这一块要等真的有 PR 的 CI 变红才能看全，没法人为造一个。先确认两件能马上看的：

| # | 做什么 | 应该看到 |
|---|---|---|
| 3.1 | `pnpm lingtai doctor` | GitHub App 的权限里要求 `Actions: write`；如果这个安装还没批准，会按名字指出来，并说去哪里批准 |
| 3.2 | 去 GitHub App 的安装页批准 `Actions: write`（如果 3.1 说没批准） | 再跑 doctor，这一行变绿 |

下次 PR 的 CI 红了，按顺序会发生（在 PR 页上看）：
1. 只重跑失败的 job，同一个提交。重跑绿了 → PR 页标 *flaky*，照常往下走（#1633）。
2. 还红 → 灵台读失败信息：哪个 job、哪一步、命令、注释、那一步的日志摘录。PR 页显示这些，**页面不再调 GitHub**（#1609、#1610、#1634）。
3. 自动开一张 `lingtai:pr-fix` 票，正文里带失败信息和命令；同一个提交只开一张（#1635）。
4. 最多自动开两张；第三次还红就等你，PR 页列出那两张票（#1636）。

CI 一直不出必需的检查时：等到 `pr.ci.required` 的超时，PR 页说 `ci-timeout`，**并且点名哪几个必需检查从没报告过**，附上这个 head 的 runs 链接（#1730）。

这一块在 Studio 上已经真跑过一次，可以对照：灵台仓库的 PR #1728 先是两个 integration 检查根本没出来，一直是 draft；修好后 integration 红在 Chromium 下载上，灵台自动开了 pr-fix 票 #1731，落地后 PR 转绿、变 ready。

---

## 第 4 块：凭据、讨论 agent、doctor（#1612–#1618、#1621、#1638）

> **12-20 重跑** 🟡 · 4.1 ✅ `token --help` 列出 Claude、Copilot、Codex；4.2 凭据都有效（所以看不到修复建议那行），不报价那句是大白话；4.4 ✅ 没写 `discuss.agent` 时 doctor 显示 *first usable of claude-code, codex, copilot*；4.3、4.5 没重做
>
> **🟡 大部分通过 · 12-18** · 4.1 通过；4.2 凭据都有效，看不到修复建议那一行，不报价那句是大白话；4.3 那一行在 `/p/<project>/recipe` 的 *Discussions*（`/setup` 现在是 404，本文的位置过时了）；4.4 默认 *first usable of claude-code, codex, copilot*；4.5 能答，但答错了 attempt：它拿到的日志只标运行 id，不知道哪个是 attempt 2 → #1873；4.6 用 `--defaults` 走的，没看到

| # | 做什么 | 应该看到 |
|---|---|---|
| 4.1 | `pnpm lingtai token --help` | 有 claude、copilot、**codex** 三个；每个都先说怎么拿到凭据，再问你要（#1612） |
| 4.2 | `pnpm lingtai doctor` | 每个凭据那一行的修复建议只写一条 `lingtai token <runtime>` 命令（#1638）；不报价的 runtime 那句用大白话说什么在限制它的花费（#1621） |
| 4.3 | 看板 `/p/<project>/recipe` 页（原来写的 `/setup` 已经没有了） | 有一行写着讨论由哪个 agent 回答（#1616） |
| 4.4 | recipe 里没有 `discuss.agent` | 默认用本机能跑的第一个：claude-code、codex、copilot；都不能跑时 doctor 才警告（#1615） |
| 4.5 | 在任一任务页的 Discussion 问一句话 | 能回答；它在沙箱里跑（#1614） |
| 4.6 | 0.7 的 `lingtai add` | 已经顺带看过：中途提出帮你配凭据（#1613），最后一问的措辞（#1618） |

---

## 第 5 块：judge 的回答不再读不懂（#1622、#1671–#1675）

> **🟡 第一条看到了 · 12-18** · Django #1 上 findings 判官和 acceptance-red 判官都给了结构化回答（`StructuredOutput`，各 2 轮约 $0.11），票照常往下走，没出现“读不懂 judge 的回答”。后两条（读不懂时发回再问、任务页显示原话且没有 *Merge anyway*）这次没触发

这块是被动的，没法主动触发。以后有票停在 judge 那里时看一眼：

- judge 的回答是结构化的，不再出现“读不懂 judge 的回答”就直接停下；
- 真读不懂时会先把它的原话和读不懂的原因发回去，再问一次；
- 还是读不懂，任务页说明原因、显示 judge 的原话，**不会**出现 *Merge anyway* 按钮（#1675）。

---

## 第 6 块：一次跑两张（#1709） — **通过**

> **✅ 已测 · 12-15 · 通过**

| # | 做什么 | 应该看到 |
|---|---|---|
| 6.1 | chapter-garden 上同时放开两张票，看 `pnpm lingtai status chapter-garden` | 两张同时在跑（`at once 2`）。Foundry 设了 $100 的每日上限，不影响这一项 |
| 6.2 | 看板首页 | 在跑的数字也是 2 |

---

## 第 7 块：网站和文档的中文（#1427、#1660–#1670、#1625–#1627、#1707） — **通过**

> **✅ 已测 · 12-15 · 通过**

```
cd ~/workspace/lingtai && pnpm --filter @lingtai/site dev
```

打开 http://localhost:3300/

| # | 看什么 | 应该看到 |
|---|---|---|
| 7.1 | 首页 | 口号是 *Agents play. Lingtai conducts.*；Solo/Team 那一节是两张分支图加“团队的一天”四步，提到 Copilot（#1627、#1670） |
| 7.2 | 右上角切换语言 | 进入 `/zh/`，首页用你自己的诗经两句做 hero（#1663） |
| 7.3 | 中文的各章 | 第 1–12 章、requirements、upgrading、插件页都有中文（#1664–#1669） |
| 7.4 | 一页还没翻的 | 显示英文，不报错（#1660） |
| 7.5 | 英文改过、中文没跟上的一页 | 页面上说英文自那以后改过（#1661）；`pnpm docs:zh` 列出这些页 |
| 7.6 | 验收相关的文档 | reference、CLI、插件页、the pass、验收指南讲的都是 cases、`{run:dir}`/`{port:<name>}`、SEED.md 种子、`seed run`/`verify init`（#1707）。拿 1.1–1.4 实际做的对照，看文档有没有漏步骤 |

---

## 第 8 块：发版说明（#1623、#1624）

> **⬜ 未测（等 tag）· 12-18 预演了 8.1 的一半** · 按发版流程的同一段范围（`v0.16.0..origin/main` 的合并提交）数出 183 张票，追平合并都正确排除。但**手工合并不会被算进去**：只认 `Merge branch 'agent/N' into HEAD`（`packages/repo/src/landing-subject.ts:13`），今天手工合的 #1821、#1846、#1861 写的是 `… into steven-zhc/studio`，进 main 之后不会出现在 *Tickets landed* 里（见记录，待定）

等打 0.17.0 的 tag 时看：

| # | 看什么 | 应该看到 |
|---|---|---|
| 8.1 | 发版说明 | *Tickets landed* 和 *Decisions* 两节，要包括经由合并 PR 进来的票和 ADR，不能漏 |
| 8.2 | 装好的 0.17.0 二进制上跑 `lingtai verify install` | 发行版里带着 `playwright-core`，二进制从自己旁边加载它；Chromium 下载到 `<LINGTAI_HOME>/browsers`（#1719、#1720、#1731） |

---

## 第 9 块：每张票一个文件夹（#1722–#1724） — **通过**

> **12-20 重跑** ✅ 9.2 · 把 `ticket:` 换回 `file:`，`status` 报 recipe 无效并点名：*`file:` is retired — write `ticket: tickets/{{issue}}` …*；换回后有效
>
> **✅ 已测 · 12-15 · 通过**

| # | 做什么 | 应该看到 |
|---|---|---|
| 9.1 | 在 `~/workspace/lingtai` 里 `ls tickets \| wc -l`、`ls tickets/1547` | 约 1000 个文件夹；`tickets/1547/` 里有 `design.md`、`cases.md`；没有 `e2e/cases/` 了（#1723） |
| 9.2 | 备份 `~/.lingtai/chapter-garden/recipe.yml`，把 1.4 里的 `ticket: tickets/{{issue}}` 换成 `file: doc/design/{{issue}}.md`，跑 `pnpm lingtai status chapter-garden` | 按名字拒绝：`` `file:` is retired — write `ticket: tickets/{{issue}}` ``…（#1722）；`verify.cases` 同样被拒。**试完用备份还原** |
| 9.3 | 看板 `/p/chapter-garden/recipe` | design 那一步显示 `keep the note`（`ticket: tickets/{{issue}}`） |
| 9.4 | 1.5 那张票落地后 | chapter-garden 的 `tickets/N/` 里有 `design.md`、`cases.md`、`TICKET.md` 三个文件（见 1.5.7） |

---

## 记录

| 机器 | 步骤 | 结果 | 备注 |
|---|---|---|---|
| Studio | 旧 1.1 | 拒绝 | 不带 `--project` 时报 `name the project: lingtai pr <project> (chapter-garden, lingtai)`：提示里的 `lingtai pr <project>` 是错的。`chooseProject`（`apps/cli/src/pr.ts:406`）被 `verify`、`verify init`、`seed` 共用，命令名写死成了 `pr`，应说 `--project <p>`。12-13 在 `main` 上仍是原样。→ #1842（`chooseProject` 带上命令名） |
| Studio | 旧 1.1 | 失败 | 在 `~/workspace/lingtai` 里跑 `verify --env web`：Next 16 *Another next dev server is already running*（常驻看板也从这个目录起）。→ #1725（hold）。Foundry 上在 chapter-garden 的检出里跑，碰不到 |
| Studio | 旧 1.1 | 已修 | 输出里灵台的话和子进程的输出混在一起。→ #1726，已落地，Foundry 上 1.1 验 |
| Studio | 旧 1.2 | 已不在 | `verify --help` 里的 “A `given:` line is broken here (no seed declared)”：12-13 的 `main` 上已经没有这句 |
| Studio | 第 9 块 | 待处理 | #1724、#1726、#1727、#1729、#1730、#1731 的设计笔记还在 `doc/design/<n>.md`，不在 `tickets/<n>/design.md`：它们的 design 是在 0.17.0 合进 main 之前的 daemon 上跑的。要一张小票把这 6 个文件搬过去 |
| Studio | 12-09 | 已修 | daemon 换到 0.17.0 后 recipe 判无效（`file:` 已删），队列列不出来；改成 `ticket: tickets/{{issue}}`，备份 `recipe.yml.bak-20261209-pre-ticket-folder` |
| Studio | 12-09 | 已开票 | launchd 服务名带 Nextloom → #1733（改名 + doctor 提示旧 plist）、#1734（文档），都 hold |
| Studio | 12-09 | 已做 | `chapter-garden` 在 Studio 上暂停，改由 Foundry 领票 |
| Studio | 旧 1.2 | 改设计 | `seed write` 那句话 took 了，但 agent 是往 `attempts-past-admit` 的 `SEED.md` 里加了 4 行：一个种子一个场景，项目、票、attempt 全在里面，别的状态复用不了。→ 0132 §12–§13 改成一种数据一个种子、状态是参数、`needs` 串链（PR #1756），票 #1757–#1761。这个种子已经合进 `main`，由 #1759 删掉 |
| Studio | 旧 1.2 | 已修 | `seed write` 前两轮没 took，屏幕上什么都没说就进了下一轮：没 took 的原因只写进给 agent 的 notes，不打印给人。12-15 的 `4d4f4c51d` 已修：每轮先打印试跑的结果，再逐条打印 `sent back: …`（`apps/cli/src/seed-branch.ts:488-490`、`:712`），同样的理由连着出现就停下；12-18、12-19 写种子时都看得到 |
| Studio | 12-13 | 已开票 | 想看一个种子要什么参数，没有命令 → #1754 `seed show <name>`，已落地 |
| Studio | 12-13 | 已修 | 看板说 recipe 无效：`acceptance:` 在 `design` 下，新代码只认 `implement`（#1752）。把 `cases` 挪到 `implement:`，备份 `recipe.yml.bak-20261213-cases-to-implement`。但 daemon 还是 #1752 之前起的，反过来拒绝新写法，12:44 起 lingtai 不接活；`lingtai shutdown` 后重启到 `11a752c` 恢复。教训写进了 1.4：先重启，再改 recipe |
| Studio | 12-15 1A.3 | 已修 | 参数调用让模型“每个参数都给值”，`attempt` 的 `until` 和 `red` 都给了值，检查拒绝 → #1815（PR #1816）。合进去后改成“句子没说的留空”，`project` 也被留空了，`taken.ts --project ''` 失败。本地重写：每个参数都要值，只有说了省略时怎样的、和二选一的另一个可以空 |
| Studio | 12-15 1A.3 | 已修 | 参数对了，attempt 还是没 took：_the red step's evidence is not the one asked for_。模型在命令里把 770 个字符的证据重打成了 920 个。改成命令里写 `{param:evidence}`，由灵台换成加引号的值 |
| Studio | 12-15 1A.3 | 已修 | 三个种子都 took，打开地址首页什么都没有：环境里没有写投影的进程，`lingtai.db` 里只有 `events`，没有投影表。补上项目的 `repo.remote` 后，队列又报 `TicketSourceConflict`（票表模式的项目里出现了 GitHub 编号的票）。根本原因是种子拼出了灵台造不出来的状态，每个种子的检查只看“我写进去了”，没人看“灵台读得懂”。改：种子按 `add --local` 和票表造（票号从 1 开始），环境的 `start:` 换成 `pnpm e2e:start`（看板 + `daemon --no-conduct`），recipe 备份 `recipe.yml.bak-20261215-pre-e2e-start` |
| Studio | 12-15 1A.3 | 待定 | 模型给的证据长度不准（要 600，两次给了 770、970）。模型数不了字符；可以加一种由灵台展开的参数写法（比如“重复 N 次”）。**还没开票** |
| Studio | 第 3 块 | 通过 | 12-15 验过。真跑的一次：PR #1813 的 integration（postgres、sqlite）红了，灵台自动开了 pr-fix 票 #1814，落地后 PR 转绿 |
| Studio | 第 6 块 | 通过 | 12-15 验过，并发开到 4，一次跑了 4 张（后来为了机器不卡又降回 2） |
| Studio | 第 7 块 | 通过 | 12-15 验过 |
| Studio | 第 9 块 | 通过 | 12-15 验过 |
| Studio | 12-17 1C.1 | 已知 | 改 seed 语法的票（#1825–#1830）落地后要重启 daemon 才生效；`#1828` 带进来的一个 `.js` import 让 CLI 起不来，当场修了（`320ea8412`） |
| Studio | 12-17 1C.2.1 | 通过 | #1823 落地。票正文里留着一段旧的回答，把 design 带偏过一次；改正文后过了。**这期不做**（12-17 定） |
| Studio | 12-17 1C.2.2 | 通过 | #1740 落地：判官把一行判给工具，自动开了 #1832、#1833（hold）。这两张的标题读着别扭（“the seed The …”）→ #1841 |
| Studio | 12-17 1C.2.3 | 手工落地 | #1821 跑满 6 轮还是红在第 25 行，判官每次判给代码。原因：验收用的是 daemon 里**旧的** verify runner，这张票改的正是 runner，自己的代码验不了自己。手工合进 studio（`78ed5a0`）并重启。定的规矩：改 daemon 验收时会用到的代码的票，写成 brief、用单元测试证明，落地后马上重启，**不开票**。任务页看不出每轮验收在哪个 commit 上跑 → #1840、#1849。UC4 本身写错了（demo 数据里没有会开新标签页的链接），而且搜索结果是后加载的、runner 没等到 → #1846 |
| Studio | 12-17 1C | 待讨论 | brief 票以 AgentCrashed 结束时不照样落地 |
| Studio | 12-17 1B.3 | 已改文档 | `verify init` 自己提交并推到 `lingtai-base`，本文原来写的手动提交不用了。确认那一问要终端，脚本里跑不了：要不要加 `--yes`，**待定** |
| Studio | 12-17 1B.3 | 已开票 | 打断的 `verify init` 留下种子认领锁，下一次被挡住，手动删了两个锁文件 → #1838 |
| Studio | 12-17 1B.4 | 已改文档 | `seed run` 那条链 author 是 skipped（示例数据里有这位作者），不是三环都 took |
| Studio | 12-17 1B.6.5 | 已开票 | cases 的格式检查读不了带否定或“并且”的一句，报错也不说是哪一行 → #1834。环境出错停下时 `--into-body` 不给用 → #1835。`ticket edit` 只能开编辑器，脚本改不了正文 → #1836 |
| Studio | 12-17 1B.6.4 | 已开票 | build 的 `npm test` 在沙箱里跑，起不了内存 MongoDB（下载 403、写 `~/.cache` 和读状态目录 `EPERM`、监听本地端口被拒，#1819 也没让它过）。定的：**只有 agent 在沙箱里**，项目自己的命令都在沙箱外跑，只给项目声明的变量（ADR 0127 §15 已改）→ #1843；agent 要跑测试时请灵台在沙箱外跑 recipe 里声明的命令 → #1848；沙箱外的命令读文件怎么限制，下一期讨论 → #1844（hold）。#1845 关了 |
| Studio | 12-17 1B.6 | 已开票 | base 红时提示让人 `start-new-attempt`，照做被拒 `not-blocked`；其实改了 recipe 或 base 往前走，票自己就回来 → #1837 |
| Studio | 12-17 1B.6 | 待讨论 | 关掉的 `fix(base)` 票（locallibrary #2）在 status 里还挂在“等你处理” |
| Studio | 12-17 1B.6 | 已开票 | `lingtai now` 不带参数只报 `Missing required argument: project` → #1842 |
| Studio | 12-17 1B.7 | 已开票 | 手工 `verify run` 不跑 `given:`，有种子的 cases 手工跑不了 → #1839；文档跟着改 → #1847 |
| Studio | 12-17 1C.2.3 | 已关 | #1846（settle 等 `aria-busy`）也是改验证路径的票：所有红都被判成工具，`rerun-blocked` 不在可选项里，停下等人。测过后手工合进 studio（`0ff53323b`），关票 |
| Studio | 12-18 1C.2.3 | 已开票 | #1846 落地后 settle 一直等不完看板里一个永远 `aria-busy` 的骨架，`/p/demo/pr` 和打开的标签页都失败 → #1856（到上限照常往下走，附一句说明） |
| Studio | 12-18 1C.2.3 | 已定、已开票 | 根本原因：验收在 daemon 进程里用它启动时的 runner 跑，改 runner 的票被旧 runner 验。定的：**改验证路径的票不跑验收，靠单元测试**，落地后提示重启 → #1858；brief 票验收还红、只剩交给人时照样落地 → #1859。“runner 跟着 base 走”的方案起草了，放进 backlog |
| Studio | 12-18 1C.2.3 | 已关 | #1821 第二次手工合进 studio（`0d7fa1c04`），按 #1858 的规矩不再跑验收，关票。重启后用新 runner 手工跑它的 cases：5 个过 4 个，UC4 红 |
| Studio | 12-18 1C.2.3 | 已开票 | UC4 的根本原因在 runner：看板确实开了新标签页，但验收用的看板是 `next dev`，第一次访问 `/report` 要现场编译好几秒；Playwright 要等新标签页第一次导航完才把它列进 `pages()`，tab 步骤只看一眼就判 *no tab was opened* → #1860（等新标签页加载，有上限） |
| Studio | 12-18 1B.7 | 待定 | 手工 `verify run` 时种子的 `taken-if` 用 `curl` 查应用，被应用自带的 `express-rate-limit` 挡回 429。示例仓库要在验收环境里关掉限流 |
| Studio | 12-18 | 已开票 | #1852（任务页铺满窗口）的 cases agent 要“等人决定”和“已落地”的票，种子造不出来，停下问人。答：只用现有种子，这两种布局人对照图目测；种子另开 → #1861（`wait`）、#1862（`landing`） |
| Studio | 12-18 | 已定 | 文档示例改成 MDN LocalLibrary 的两个版本：Express（第 1B 块）和 Django（新第 1 块），都是你名下的 fork；chapter-garden 不再用，原第 0 步和第 1 块删掉 |
| Studio | 12-18 | 待查 | 重启后 `lingtai status` 一直说 *the daemon is draining*，其实 daemon 在正常领票；重启前发的 `now` 也没传到新 daemon，要重发 |
| Studio | 12-18 1.1 | 已改文档 | Django 版的 `manage.py test` 要先 `collectstatic`（whitenoise 的 manifest 存储），不然 24 个 error；项目 README 写了，本文漏了 |
| Studio | 12-18 1.2 | 已解决 | `lingtai add steven-zhc/django-locallibrary-tutorial` 停下：App 在 steven-zhc 上的安装缺 `actions: write`、`checks: read`、`statuses: read`，要到 https://github.com/settings/installations/158078268 接受。doctor 按设计不查安装权限（`skip github: installation`），所以 3.1 说的“doctor 按名字指出来”现在由 `add` 来做。先注册成本地项目继续。12-18 改用 `github.auth: gh`，不再需要 App，注册通过 |
| Studio | 12-18 1.2 | 已开票 | 向导没认出 Python 项目：只有 `requirements.txt`、没有 uv/poetry 锁文件时按设计不提 install/build（`packages/setup/src/detect-setup.ts:420-462`），只在提问旁边附一句提示；`--defaults` 下提示不打印，项目以“无 install、无检查”注册。要不要认 `requirements.txt` + `manage.py`，要你定 → #1876 |
| Studio | 12-18 1.3 | 已开票 | `verify init` 在仓库外的临时目录里试示例种子，提示也不许用相对种子目录的路径；真正跑种子是在 worktree 里种子自己的目录。Django 的种子只能走 `manage.py`，两次起草一次 took 一次没 took，落地的那个实际跑不了 → #1874 |
| Studio | 12-18 1.3 | 已知 | `verify init` 的确认能用 `expect` 驱动，pty 要设宽度（`stty_init "columns 220"`），不然 clack 的提问一字一行，匹配不上 |
| Studio | 12-18 1.4 | 已定（设计如此） | `seed run` 一句话要两本副本答 *no seed fits*：一条链里每个种子跑一次。要几本就写几条 `given:` |
| Studio | 12-18 4.5 | 已开票 | Discussion 问 attempt 2，答成 attempt 1、说看不到 attempt 2：给它的日志只标运行 id，没说哪个运行是第几次 attempt（`apps/cli/src/discuss.ts:283-327`）→ #1873 |
| Studio | 12-18 4.3 | 已改文档 | 讨论由哪个 agent 回答，那一行在 `/p/<project>/recipe` 的 *Discussions*；`/setup` 是 404 |
| Studio | 12-18 8.1 | 待定 | 手工合并的提交主题不是 `Merge branch 'agent/N' into HEAD`，发版说明数不到 #1821、#1846、#1861。要么以后手工合并用这个主题（`git merge --no-ff -m "Merge branch 'agent/N' into HEAD"`），要么解析器也认 `into <个人分支>` |
| Studio | 12-18 | 已知 | 删掉的 `locallibrary` 项目 doctor 还报三条 problem（*refused by the last turn*、recipe 不解析、环境读不了）；没有“移除项目”的命令。`lingtai status` 也照样列出删掉的 `locallibrary` 和 `django-locallibrary`，后者写 *recipe INVALID — no recipe at …* |
| Studio | 12-18 1.6 | 已开票 | Django #1 第 0 轮 build（`manage.py test` + 验收）全绿；review 的 blocker 修完后，同样的用例两轮红在“2 of 3 copies”：`bookinstance` 的 `taken-if` 只问“有没有这样一本”，第二条要同样状态副本的 `given:` 被当成已有而跳过。判官判 cases，cases agent 提异议，停下等人（约 $3.3）。技能没讲“同一种数据会有好几个”→ #1875。项目这边用 `seed write` 给 `bookinstance` 加了 `imprint` 参数，`start-new-attempt` 重来。本地项目上的第二次 attempt（`bookinstance` 加了 `imprint` 区分副本）实现、cases、`manage.py test` 都过，验收又红：库里有两本 *Dune*，检查落在另一本的页面上；cases agent 不认那一行，停在等人（约 $1.8，整条链约 $5 加没计价的 codex）。本地项目随后撤掉，没再回答 |
| Studio | 12-18 1B | 待定 | daemon 重启后自己领了 Express 项目票表里的旧 #1，两次 attempt 都停在 implement：第一次 cases agent 报 *missing-seed*（Express 的 `bookinstance` 种子只造 Loaned 的副本），第二次 cases 有 runner 做不了的步骤；写代码的 agent 在沙箱里起不了内存 MongoDB（`listen EPERM`，#1848 未落地）。没再花钱 |
| Studio | 12-18 1.6 | 已开票 | fork 的 #1 落地时验收 0/2：`Check that the page says "X"` 译成 `check: the page contains "X"`，取值模型把“the page”当成地址，拿 URL 去比（`packages/verify/src/run.ts:547-551`、`:583-589`）；判官判成 runner 的问题，票照常落地。反过来的 `does not contain` 读地址时对任何页面都是绿的 → #1877 |
| Studio | 12-18 1.6 | 已改文档 | 1.6.5 说 fork 上有 draft PR 指向 `main`；团队项目的 draft 在灵台里，`lingtai pr submit` 才在 GitHub 上开 PR。这次没 submit |
| Studio | 12-18 1.7 | 已开票 | 手工跑 cases，UC1 的列表里有两本 *Foundation*：`namesAParam` 只认 `$name`（`packages/verify/src/seed-lint.ts:72-74`），Python 种子的 `taken-if` 用 `os.environ['title']` 读参数，于是不预检，种子再跑一遍又造一本书；`seedLint` 也不提醒。本地项目第二次 attempt 的“两本 Dune”也是它 → #1878 |
| Studio | 12-18 | 已做 | 你定的：种子跟着 fork 的 `main` 走。Django fork 的 `main` 加了 `b5d6aeb`（`e2e/seeds/` 四个种子、`write-seed` 技能、`e2e/example.md`），和 Express fork 的 `e2f44c4` 一样；应用代码还是 MDN 的，票的改动不进 `main` |
| Studio | 12-18 抽查 | 通过 | 第 6 块：lingtai #1876（19:44–19:52Z）和 Django fork #1（19:48Z 领）同时在跑，跨项目也是两张。第 3、7、9 块这次没有触发的场景，没重测 |
| Studio | 12-18 1.2 | 待复查 | #1876 已落地（`0a1becd4e`）。`lingtai add` 是 CLI，不用重启；下次注册 Python 项目时看向导是否提 venv + `pip install` 和 `manage.py test`。这次没为它重跑 `add`，因为重跑会改写现有 recipe |
| Studio | 12-19 1.2 | 通过 | #1876 复查：在 scratchpad 的新克隆上跑 `add` 用的探测，提出 venv + `pip install -r requirements.txt` 和 `manage.py test`。没重跑 `add`，现有项目没动。照这两条试构建会红（`FAILED (errors=24)`，要先 `collectstatic`），向导看不出 whitenoise 的 manifest 存储，要人补；**还没开票**，算不算灵台的事要你定 |
| Studio | 12-19 1.7 | 通过 | Django #1 的 cases 在 `c5ec83a` 上手工复跑 2/2 绿：三条 `given:` 只造一本 *Foundation*（第二、三条 `author`/`genre`/`book` 都 skipped，#1878 生效）；`the page contains "…"` 读页面文字，每步约 2 毫秒，不调模型（#1877 生效） |
| Studio | 12-19 1B.6 | 落地 | Express #1 第 3 次 attempt 落地到 `lingtai-base` 的 `413e4b9`，$2.68 + ~$0.65 估算，4 轮修复。12-18 停下是因为 cases 写成 `contains the word "X" = "yes"`，这次第一稿就过了格式检查（#1880） |
| Studio | 12-19 1B.6 | 待定 | cases agent 第一稿的检查落在整张副本列表上（“第一行是…”、“列表有 2 行”），没想到示例数据的 11 个副本也在列表里；判官判给 cases 才改。改完的 cases 不再检查“*Available* 排在借出的后面”，票里这一句没人验 |
| Studio | 12-19 1B.6 | 待定 | 种子的 `taken-if` 用正则读列表的 HTML（`e2e/seeds/bookinstance/taken.mjs:17` 要 `<a href="…">` 不带别的属性）。design 因此叫实现者“保持种子读得懂的结构”；第 2 轮实现者给 `<a>` 加了 class，`given:` 报 *run made the data, but taken-if: says it is not there*，下一轮把 class 去掉迁就种子。验收工具在约束被测应用的写法。**还没开票** |
| Studio | 12-19 1B.7 | 通过 | Express #1 的 cases 在 `413e4b9` 上手工跑 2/2 绿，`seeds.log` 里没有 429：fork 的 `RATE_LIMIT=off` 生效，12-18 那条“待定”了结 |
| | | | |
| Studio | 12-20 1.2 | 已开票 #1922 | `add` 一路接受默认值不跑试构建（*trial not run — the defaults never run it*），#1886 的提示在默认路径上出不来，第一张票的 build 直接红 |
| Studio | 12-20 1.2 | 已开票 #1923 | `add` 把输入的检查顺序写反（先 `collectstatic` 再 `test` → recipe 里先 `test`），名字截成 `collectstati…`；新 worktree 照这个顺序必红 |
| Studio | 12-20 1.2 | 已开票 #1924、#1927 | `add` 的小问题：“在沙箱里跑 agent 和 build 命令？”后半句过时（#1843 后 build 在宿主机）；相对路径 `.venv/bin/python` 被说成不在 PATH；输出里有 `ticket snapshot decode failed, reducing from version 1: TicketCodecError` |
| Studio | 12-20 1.6 | 已开票 #1918 | runner 的 `open` 把用例路径接在 `open:` 地址后面（`packages/verify/src/run.ts:434`，`:402` 的 taken-when 同样），`open:` 是 `…/catalog/` 时 `/catalog/books/` 变成 `/catalog/catalog/books/`。`verify init` 给 Django 起草的就是 `…/catalog/`。绝对路径应按站点根解析。改验证路径，brief、单测、落地后重启 |
| Studio | 12-20 1.6 | 待讨论 | 上一条是灵台 runner 的红（路由照判官的判法走，判官判给了 cases；另外 `open` 遇到 404 也算过，红才落到下一步点击上，像是 cases 的错），却没判成工具、开 bug 票、票照常走，而是 cases agent 提异议后停下等人 |
| Studio | 12-20 1B.6 | 已开票 #1919、#1920 | 判官判工具/偶发后，build 从第一项检查整个重跑；第二遍里一个无关检查偶发红，就把判定推翻了（express-rerun #1 因此停下） |
| Studio | 12-20 1B.6 | 更正 | 原记的“验收应用和 build 共用 `~/.cache` 撞锁”不成立：验收环境把 mongod 下到自己的 `{run:dir}`；`~/.cache` 里的二进制是那次失败的 `npm test` 运行中写下的，更像同一次 `node --test` 的几个测试文件抢着下载。失败的输出也存了（StepEnded 的 evidence，任务页能看到整段）。真问题是重跑那次 `npm test` 先红后绿，偶发规则只认 vitest 的输出，数不出失败的测试，就判成红 → #1920 |
| Studio | 12-20 1B.6 | 已开票 #1921 | 修复 agent 里 `lingtai-hook run test` 什么都不打印，连 `exited <code>` 也没有（两轮都这样），agent 退回沙箱里 `npm test`，起不了 mongod |
| Studio | 12-20 1B.3 | 待讨论 | MDN 原版 Express 有限流（每分钟 20 次），`verify init` 和 write-seed 都没关它，种子撞 429。fork 里是 `RATE_LIMIT=off` |
| Studio | 12-20 1.6 | 已开票 #1925 | `ticket new`、`ticket list` 不从当前目录推断项目（`verify`、`seed` 会），多项目时必须 `--project` |
| Studio | 12-20 1.4 | 已开票 #1926 | Django 的 `seed run` 在环境准备（venv + pip install）的约 4 分钟里一句输出都没有 |
| Studio | 12-20 | 已开票 #1928–#1934 | 测试项目越堆越多，没有移除项目的命令 → `lingtai remove <name>`（讨论中） |
| Studio | 12-20 | 已开票 | 文档票 #1890–#1917（0.17 文档：网站的项目选择块、ADR 0132、各章和教程换成 LocalLibrary），都 hold；Express fork 的种子去掉 `NODE_USE_ENV_PROXY=1`（`7f822dc`，整条链在 fork 上跑过） |
