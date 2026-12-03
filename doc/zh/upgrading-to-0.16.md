---
source: doc/upgrading-to-0.16.md
blob: a43e04fbdfe3f485348d9de6e840628b62c8dd1c
---

# 升级到 0.16

这一页写给 0.16 之前创建、现在仍在运行的项目。它把项目带到 0.16,不需要取消任何票的 hold,也不改变项目的行为。这里没有什么是紧急的:你不去动的项目仍然是 **solo**,这是 Lingtai 一直以来的运行方式。

对你来说有哪些变化,按你遇到的顺序:

1. 每一个 GitHub App 的安装,都要被请求批准两项新的只读权限,只此一次。
2. recipe 里原来写 `base` 的地方现在写 `branch.main`,原来写 `take: both` 的地方现在写 `take: all`。旧写法会被拒绝,所以这一步要在任何重启之前做。
3. hold 标签是 `lingtai:hold`,不再是 `agent:hold`。
4. recipe 可以写 `mode: team`。没有写明 mode 的 recipe 是 `solo`。

请按这个顺序做。顺序错了要付出代价:daemon 重启到一份仍带旧写法的 recipe 上,什么都不会接;hold 标签改名的顺序不对,会让票被取消 hold。

## 1. 批准 App 的两项新权限

*每一个 GitHub 上的项目,无论 solo 还是 team。* Lingtai 会读取团队 PR 头部的 checks 和 statuses,所以它的权限清单新增了 **Checks: read** 和 **Statuses: read**。这份清单对所有项目是同一份,`workflows` 当时也是如此,所以 solo 项目同样会被问到。在安装批准它们之前,`lingtai add` 会拒绝那个仓库,并点出这两项;已经添加的项目不受它阻拦。

安装只能接受 App 已经申请的权限,所以顺序很重要,而且只看安装本身,看不到任何需要批准的东西:

1. 把它们加到 **App** 本身,地址是 `https://github.com/settings/apps/<slug>/permissions`(组织的 App 在 `https://github.com/organizations/<org>/settings/apps/<slug>/permissions`)。把 **Checks** 和 **Statuses** 设为 *Read-only*。
2. 在**安装**上接受它们:GitHub 会给拥有该安装的账号发邮件,安装的设置页面会显示这项请求。
3. 确认已生效。在安装的设置页面上,两项权限都显示 *Read-only*,没有任何待处理的内容。**没有任何命令会重新检查一个已经添加的仓库**:`lingtai add` 在读取权限之前,就以“已添加”拒绝它,而 `lingtai doctor` 也不检查这些权限。检查发生在尚未添加的仓库被接入时(`lingtai add`,或看板的选择器,它会在安装旁边点出缺口),所以缺少的批准会在那里显现。每一项权限的完整表格在 [GitHub](github.md#one-app-and-it-is-not-a-person),新建 App 的设置步骤在[运维](operating.md)。

用 `gh` 而不是 App 的人,没有什么需要批准。

## 2. 让 `lingtai doctor` 改写旧写法

recipe 里有四种写法改了名:

| 之前 | 现在 |
|---|---|
| `repo.base`,或 `admit` 条目的 `worktree:` 下的 `base` | `branch.main` |
| `take: both` | `take: all` |
| `runtime.assignee` | `source.assignee` |
| 命令行上的 `init --base <branch>` | `init --main <branch>` |

仍然写着其中任何一个的 recipe,在 0.16 解析时会被**拒绝**,并给出一句话,点出键和修法,所以 daemon 重启到它上面什么都不会接:在为本页的其他任何事重启之前,先做这一步。`lingtai doctor` 会按键名点出它找到的每一个,`lingtai doctor --fix` 会把它们改写成**项目日志上的一次新的 recipe 变更**。`init --base` 同样被拒绝,改用 `--main`。

`--fix` 把 `runtime.assignee` 整块移走,`login` 和 `take` 一起,放到 `source:` 之下,并在同一次变更里把 `take: both` 改写为 `all`。同时写了两个键的 recipe,保留 `source.assignee`,丢掉 `runtime.assignee`。

```bash
lingtai doctor            # names the old spellings
lingtai doctor --fix      # rewrites them as a new recipe change
lingtai restart "0.16 recipe"
```

recipe 修好之后重启一次:daemon 持有的是它启动时的那份 recipe。各个标志见 [`doc/cli.md`](cli.md)。

## 3. 重命名 hold 标签,按这个顺序

Lingtai 写下的每一个 hold 现在都是 `lingtai:hold`,而 hold 只是项目的 recipe **排除**的那些标签。带有 `agent:hold` 的票,只有在 `agent:hold` 还在 `exclude` 里时才算被 hold。所以有一种错误的顺序:在票带上新标签之前,就把 `agent:hold` 从 `exclude` 里拿掉,或者只放进 `lingtai:hold`,那么你一直在 hold 的每一张票会**立刻被取消 hold**,并在下一轮被接走。

正确的顺序,由你做,而不是由 agent 做:

1. **重新打标签。** 每一张带有 `agent:hold` 的票,也加上 `lingtai:hold`。在 GitHub 上,用 `gh`:

   ```bash
   gh label create lingtai:hold --description "held by a person" 2>/dev/null || true
   gh api --paginate 'repos/{owner}/{repo}/issues?labels=agent:hold&state=open&per_page=100' \
     --jq '.[].number' |
     xargs -I{} gh issue edit {} --add-label lingtai:hold
   ```

   `gh issue edit --add-label` 要求标签已经存在,所以第一行创建它(已存在时无害)。`--paginate` 会跟随每一页,所以没有数量上限;`gh issue list --limit` 就会有,而且悄无声息。用同样不设上限的列表来验证:它会打印每一个尚未带有 `lingtai:hold` 的、处于打开状态的 `agent:hold` issue 的编号,在你继续之前它**必须什么都不打印**:

   ```bash
   gh api --paginate 'repos/{owner}/{repo}/issues?labels=agent:hold&state=open&per_page=100' \
     --jq '.[] | select(([.labels[].name] | index("lingtai:hold")) | not) | .number'
   ```

   在本地票据存储上你什么都不用做:存储自己的迁移,会在它第一次被 0.16 打开时,给每一张带有 `agent:hold` 的票加上 `lingtai:hold`,对 `agent:followup` 也这样做,后者得到 `lingtai:followup`。它不会动一张标签无法读取的票。
2. **两个都排除。** 在项目的 recipe 里,`source.exclude`(如果 recipe 在 `claim` 处声明了 `queue:` 条目,则是该条目的 `exclude`)同时列出 `agent:hold` **和** `lingtai:hold`。对于排除了旧标签却没有排除新标签的 recipe,`lingtai doctor` 会给出一条 `hold label: <project>` 警告,并说明在你手动编辑 recipe 之前什么都不会变。之后重启 daemon(`lingtai restart "0.16 hold label"`),因为运行中的 daemon 持有的是它启动时的 recipe。
3. **最后才移除旧标签。** 一旦 `lingtai status` 在项目的 `excludes` 行里同时显示两者,并且每一张被 hold 的票都带有新标签,就把 `agent:hold` 从票上拿掉,也从 `exclude` 里拿掉。

从 0.16 起,看板和 `lingtai backlog` 写的是 `lingtai:hold`,而一个人自己加的 `lingtai:` 标签在 Lingtai 写标签时会保留下来。[运维](operating.md)里详细讲了 hold 是什么、不是什么。

## 4. 想切换到 team 的话

留在 0.16 不需要你在这里做任何事。没有写明 `mode` 的 recipe 是 solo:每一张带有种类标签且没有 hold 的票都会被接走,工作落地到 `branch.main`,落地的票会被关闭。**新**项目默认是 team;已有的项目不会自己移过去。

要让一个项目成为 team 项目,编辑它的 recipe:写上 `mode: team`,给它一个 `branch.personal`(不存在时,从 `origin/<branch.main>` 创建),并且在 GitHub 上为 `take: mine` 给一个 `login`。

```yaml
mode: team

branch:
  main: main
  personal: steven-zhc/steven-s-macbook-pro

source:
  assignee:
    login: steven-zhc
    take: mine
```

team 项目只接分配给那个 login 的票,把它们落地到 `branch.personal`,并通过你提交的 PR 到达 `main`:见 [PR 的一生](team.md)和 [GitHub 上 team 项目的 PR](github.md#a-team-projects-pr)。recipe 会拒绝 team 模式下的 `take: all` 或 `take: unassigned`,也会拒绝 solo 模式下的 `branch.personal`,每一次都点名指出。切换之前要知道两件事:

- **squash 合并会丢掉合并提交保留的东西。** 用合并提交来合并 PR,团队拒绝的那一张票就是一次 `git revert`。squash 仍然算作已合并,但那些票不再是各自独立的提交。
- **两个人共用一个 Postgres 日志不受支持。** 一个个人分支对应一台机器。

这两个决定见 [0130](decisions/0130-a-project-is-solo-or-team.md) 和 [0131](decisions/0131-a-pr-goes-from-draft-to-merged.md)。
