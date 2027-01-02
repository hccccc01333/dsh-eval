# dsh-eval

[English](README.md) | 中文

**面向 [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) 的 Agent 评测平台。**

**TL;DR：** 一份 `benchmark.yaml` 进，可复现的 trace、配对统计、CI 门禁和独立 HTML 仪表盘出 —— 用证据回答一次 DeepSeek Harness 改动到底有没有变好。

[![npm version](https://img.shields.io/npm/v/dsh-eval?style=flat-square)](https://www.npmjs.com/package/dsh-eval)
[![GitHub release](https://img.shields.io/github/v/release/hccccc01333/dsh-eval?style=flat-square)](https://github.com/hccccc01333/dsh-eval/releases)
[![CI](https://github.com/hccccc01333/dsh-eval/actions/workflows/ci.yml/badge.svg)](https://github.com/hccccc01333/dsh-eval/actions/workflows/ci.yml)
[![tests](https://img.shields.io/badge/tests-567%20passed-brightgreen?style=flat-square)](https://github.com/hccccc01333/dsh-eval/actions/workflows/ci.yml)
[![license](https://img.shields.io/github/license/hccccc01333/dsh-eval?style=flat-square)](LICENSE)
[![node](https://img.shields.io/node/v/dsh-eval?style=flat-square)](packages/eval/package.json)
[![DSH](https://img.shields.io/badge/DSH-0.4.0--rc.2-blue?style=flat-square)](packages/eval/package.json)
[![platform](https://img.shields.io/badge/platform-Linux%20%7C%20Windows-lightgrey?style=flat-square)](https://github.com/hccccc01333/dsh-eval/actions/workflows/ci.yml)
[![GitHub stars](https://img.shields.io/github/stars/hccccc01333/dsh-eval?style=flat-square&logo=github&logoColor=white)](https://github.com/hccccc01333/dsh-eval?tab=stargazers)
[![GitHub forks](https://img.shields.io/github/forks/hccccc01333/dsh-eval?style=flat-square&logo=github&logoColor=white)](https://github.com/hccccc01333/dsh-eval/forks)
[![issues welcome](https://img.shields.io/badge/issues-welcome-brightgreen?style=flat-square)](https://github.com/hccccc01333/dsh-eval/issues)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square)](https://github.com/hccccc01333/dsh-eval/pulls)

![dsh-eval —— 有证据的 Agent 评测](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/hero.png)

对 headless `dsh` profile 跑 benchmark，把持久化的 session 日志收获成 trace，折叠出自动指标，评分任务成功与工具选择，并把 run 输出为报告或做对比 —— 一份 `benchmark.yaml` 进，一份 JSON run + Markdown 报告出。

> dsh 生态已有可观测与调试工具（`dsh-trace`、`dsh-tps`、`dsh-context-doctor`）。dsh-eval 补的是缺的那一格：**评测平台**。

**目录：** [Agent 评测中心](#agent-评测中心) · [能力](#能力) · [为什么选 dsh-eval？](#为什么选-dsh-eval而不是临时脚本) · [实际效果](#实际效果) · [状态](#状态) · [快速开始](#快速开始) · [Benchmark 文档](#benchmark-文档) · [指标](#指标) · [CLI](#cli) · [参与贡献与反馈](#参与贡献与反馈) · [Star History](#star-history) · [许可](#许可)

## Agent 评测中心

在已加载 dsh-eval 的 DSH 会话中，点击 **评测 → Agent 评测**。选择 1 至 4 个配置，使用内置的 6 项任务或自己的行为测试集。先预览任务、检查条件和执行次数，确认后才会启动真实 DSH 进程。只想体验界面时，选择 **查看示例报告**。

![Agent 评测中心，示例配置](assets/agent-center.png)

在任务明细中核对回答、工具调用和文件变化。面板按有效轮次计算通过率，执行异常单列。评测实验室还提供网页与代码验证、盲评、历史重放及配置对比。被动评测默认关闭。真实执行可能产生费用，请只运行可信任务和补丁，并妥善保存本地日志。

**评测工作台**　打开 DSH Web 会话，点击「新会话」旁的「评测」。在「纠正记录」勾选用例，在「测试集」核对任务、导出 Benchmark 或确认实测。在「评测报告」选择两份报告进行比较或导出 HTML。

**实验与分析**　在「A/B 实验」选择可信配置并预览执行量，或导入历史对照。「CI 门禁」可直接检查本地结果。「数据工具」支持校验、复现、重判、标签分析、排行榜和导出。

**V1.0 个人能力档案**　在真实 A/B 命令后加 `--track main --daily 80` 登记可信配置。打开 DSH Web 会话，点击左侧「新会话」旁的「评测」（侧栏收起时为蓝色波形图标），即可查阅诊断、筛选历史趋势、一键复测或开启持续检测。默认仅手动，每日上限按执行轮次计算。

## 从会话纠正记录开始

在已加载插件的会话中用 `/regression history @work project-a` 增量扫描指定的会话子目录，随后用 `review` 逐条审核或编辑，`publish` 在本机保存测试集，`benchmark` 导出经过校验的原生评测文档。全程无需调用模型。

Regression 已合入 DSH Eval。在仓库根目录运行 `node packages/eval/regression/cli.js demo` 可以直接查看离线示例。聊天配置加载本包后输入 `/regression demo`，评测配置使用 `dsh --profile eval regression demo`。

输入 `/regression demo preview` 可在聊天里生成离线示例看板。先用 `scan` 查看候选，再用 `approve` 选定用例。名称前加 `@` 可跨会话复用。用 `retest` 按基准次数复测，用 `dashboard` 保存 HTML 对比看板。`run`、`retest`、档案复测和自动检测会调用模型。[查看完整示例、数据位置和迁移步骤](packages/eval/regression/README.md)

V0.5 可用 `ab --affected --diagnose --plan` 离线预览受影响的用例和执行次数。去掉 `--plan` 后会调用 Agent，并对退化项做单因素复测。在 DSH Web 输入 `/regression` 并选择「查看示例对比」，可直接在会话里查看结果。

V0.4 支持逐轮检查模型路由、插件状态和版本、Skill 与项目指令摘要。打开 `index.html` 筛选结果、查看配对轨迹和未知项，或读取 `configuration.json`。支持客户端扩展的 DSH Web 可通过 `/regression` 菜单选择离线操作。

用 `dsh --profile eval ab reviewed.json --a base.yml --b candidate.yml --out experiment` 对照两套真实 headless 配置。该命令可能产生模型费用，输出目录包含原始补丁和会话轨迹，请保存在本机。

## 能力

- 🏃 `dsh eval run benchmark.yaml` —— 每个 case × trial 编排一个 headless `dsh` 子进程
- 🧵 从持久化 session 日志收获 trace（模型看到的每个字节都能从日志重建）
- 📊 自动指标：任务成功、工具成功、工具选择准确率、steps、token、延迟、成本、重试、无效工具调用、上下文用量
- ✅ 脚本化评分：工具约束（`tool`/`tools`/`toolAnyOf`/`toolRegex`/`toolNot`）、检查命令（`check`/`checkArgv`/`checkShell`），以及无需 LLM judge 的 `answerRegex` 最终答案检查
- ⚖️ LLM judge：最终答案得分与幻觉标记，支持金标答案，判官失败显式可见
- 🧬 子 agent trace 合并：子 session 日志折叠进 trial 指标
- 🆚 配对 A/B：同 case 的胜/负/平统计
- 📐 配对推断：带功效/最小可检出样本量下限的精确符号检验，每个均值差给出固定种子 bootstrap 区间，并对报告内的整个推断族做 Bonferroni 校正
- 🛡️ 可靠性：从 trial 直接推导每个 case 的 pass@1 / pass@k / pass^k、不稳定 case 列表、最难 case 排名，以及把超时/失败 trial 保留在分母中的严格通过率
- 🎯 精度：单 run 通过率（含把所有 trial 计入分母的严格 pass@1）的固定种子 bootstrap 区间，以及延迟 p50/p95，让小样本 run 坦白展示不确定性
- 🤝 一致性：判官与脚本评分的一致率和 Cohen's kappa，可用真实检查校验代理判官是否可信
- ⚡ 并发 trial：`concurrency` / `--concurrency` 让多个 case × trial 同时跑，结果顺序不变
- 🔁 keyless 回放：有 key 时录一次，CI 里从录制日志复现
- 🔌 跨 harness 导入：`dsh eval import codex|claude-code <log> --out run.json`
- 📝 `dsh eval report run.json` —— 带每个 trial 评分、合并比率、可靠性与精度区块的 Markdown 报告；`--brief` 输出紧凑终端摘要，`--json` 输出全部派生区块的结构化数据
- 📤 `dsh eval export run.json [--out trials.csv]` —— 逐 trial 的扁平 CSV，便于表格与 notebook 分析，公式注入与引号均已安全转义
- 🖥️ `dsh eval dashboard a.json [b.json ...] --out report.html [--metric strictPassAt1]` —— 独立 HTML 仪表盘：单个 run、双 run 对比，或三个及以上 run 的排行榜（`--metric` 仅用于排行榜，含对领先者的配对判定），自动适配深色模式，无外部依赖
- 🔎 `dsh eval validate benchmark.yaml [--json]` —— 运行前预检 benchmark，在花 token 前提示证据薄弱环节
- 🔏 `dsh eval provenance run.json benchmark.yaml [--json]` —— 校验 run 中保存的 benchmark 摘要与当前 YAML、提示词、工作区和回放输入是否一致；缺失或不一致时退出码为 1
- 🏆 `dsh eval leaderboard a.json b.json c.json` —— 按任务成功率给任意数量的 run 排名，显示与领先者的差距，并给出对领先者的 Bonferroni 校正配对判定；`--metric strictPassAt1` 改用含错误/超时的严格通过率排序，`--json` 便于自动化消费
- 🚦 `dsh eval gate candidate.json --baseline base.json --max-drop 0.05 [--max-segment-drop 0.02] [--require-significance] [--json]` —— CI 质量与资源预算门禁；显著性模式只在统计确认回退时失败；`--max-segment-drop` 可捕获整体持平但集中在某个 case tag 上的退化
- 📈 `dsh eval compare v1.json v2.json` —— 带符号的 `B - A` 对比表和配对推断；`--json` 输出结构化数据
- ♻️ `dsh eval rejudge run.json --out rejudged.json` —— 用新判官模型或 rubric 离线重评分，无需重跑 agent；记录的 SHA-256 trace 摘要可拒绝被篡改的日志
- 🧪 `dsh eval reproduce run.json benchmark.yaml --out replay.json` —— 按基线记录的 seed 与覆盖项复现运行，benchmark 摘要变化直接拒绝，并打印前后完成数与成功率；`--json` 输出机器可读对比结果
- 🧩 `dsh eval segments base.json candidate.json` —— 按 case tag 对齐两次 run，输出任务成功率与判官分数的差值；支持 `--json` 与 `--out`

## 为什么选 dsh-eval，而不是临时脚本

| 关注点 | 临时脚本 | dsh-eval |
|---|---|---|
| 模型超时 | 从平均值里悄悄丢掉 | 计入严格 pass@1 |
| "B 更好" | 一个汇总数字 | 配对符号检验、功效下限、bootstrap 区间 |
| 比较很多 case | 容易挑 cherry-pick | 逐 case Bonferroni 校正 |
| 配置不同却同名报告 | 很容易误标 | 摘要覆盖 YAML、提示词、工作区与 CLI 覆盖项 |
| CI 回退检查 | 脆弱的固定阈值 | 硬资源预算 + 可选显著性门禁 |
| 判官质量 | 默认可信 | 一致率、kappa、区分度、排序准确率、Brier |
| 分享结果 | 终端截图 | 自包含 HTML、JSON、CSV |

## 实际效果

### 独立 HTML 仪表盘

![汇总卡片、双 run 对比、确认 case 变化与校准表格](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/dashboard.png)

`dsh eval dashboard a.json b.json --out report.html` 生成单个自包含文件：无 CDN、无运行时请求、无外部 CSS。双 run 视图按 `caseId` 配对 trial，展示 bootstrap 区间，并且只突出通过 Bonferroni 校正的 case 变化。

### 多 run 排行榜

![按严格 pass@1 排名并给出对领先者配对判定的排行榜](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/leaderboard.png)

三个及以上 run 时，同一个仪表盘变成排行榜。`--metric strictPassAt1` 按含错误/超时的严格通过率排序，避免模型靠"难题直接放弃"在幸存者平均值上获胜；最后一列给出对领先者的族校正配对判定。

### CI 门禁与终端输出

![带剩余时间估算的进度行，以及列出确认 case 回退的 PASS 门禁](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/cli.png)

进度行对控制字符安全且有长度上限，`dsh eval gate` 把对比变成带硬资源预算的 PASS/FAIL 构建步骤。显著性模式下，确认的 case 回退也会让门禁失败，绿灯构建不会同时宣称已知回退。

## 状态

`dsh-eval@0.6.1` · 567 个测试 · `src` 语句/分支/函数/行覆盖率 100% · 类型检查干净 · Linux 与 Windows 双平台 CI。

`0.3.1` 起可安装：`0.3.0` 的 tarball 漏掉了入口 import 的运行时模块，导致每次安装都报 `ERR_MODULE_NOT_FOUND`。详见 [CHANGELOG.md](CHANGELOG.md)。

## 快速开始

直接安装：

```sh
pnpm add dsh-eval
dsh plugin --profile eval add dsh-eval
```

工作区使用 DSH `0.4.0-rc.2` 和 Cordis `4.3.0`。兼容 DSH `0.3.0-rc.5`，也已在 `0.4.1-alpha.2` 上验证命令行和离线回放。桌面端使用随应用提供的启动器。

```sh
git clone https://github.com/hccccc01333/dsh-eval.git
cd dsh-eval
pnpm install
pnpm --filter dsh-eval build
pnpm --filter dsh-eval test
```

跑 benchmark 需要一个 `dsh` 启动器；`pnpm test` 不需要（测试套件 keyless，用 fake `dsh` 与录制的 session 日志夹具）：

```sh
dsh plugin --profile eval add dsh-eval
cp examples/minimal-benchmark.yaml benchmark.yaml  # 自包含，无需夹具文件
dsh eval validate benchmark.yaml
dsh eval run benchmark.yaml --out run-v1.json
dsh eval report run-v1.json --brief
dsh eval run benchmark.yaml --out run-v2.json
dsh eval compare run-v1.json run-v2.json
dsh eval import codex ~/.codex/sessions/.../session.jsonl --out codex-run.json
```

## Benchmark 文档

```yaml
name: quickstart
model: deepseek-v4
cases:
  - id: hello
    prompt: Reply with exactly "pong".
    expected:
      answerRegex: '^pong$'
pricing:
  deepseek-v4:
    inputUsdPerMTokens: 0.27
    cacheReadUsdPerMTokens: 0.07
    cacheWriteUsdPerMTokens: 0.27
    outputUsdPerMTokens: 1.10
```

该示例自包含：`answerRegex` 直接评分最终回复，不需要工作区或 check 脚本。可直接复制的文件见 [examples/minimal-benchmark.yaml](examples/minimal-benchmark.yaml)。每个 trial 在独立的临时工作区、隔离的 `DSH_HOME` 与非交互权限下运行，主 session 日志即该 trial 的 trace。脚本化评分（`checkArgv`/`checkShell`、工具匹配）、`workspace`、`trials`、`seed` 等字段见 [packages/eval/README.zh.md](packages/eval/README.zh.md)。

## 指标

| 指标 | 来源 |
|---|---|
| 任务成功 | `expected.check` 退出码 0 |
| 工具成功 / 成功率 | session 日志中的 tool result |
| 工具选择准确率 | `expected.tool` 子串匹配 |
| steps / turns | session 日志的 turn 与工具事件 |
| token / 上下文用量 | 互不重叠的 token 桶 + 计费上下文 |
| 延迟 | `llmMs` / `toolMs` / `ttftMs` / `latencyMs` |
| 成本 | 按模型定价表（`pricing`） |
| 重试 | `llm/retry` 事件 |
| 无效工具调用 | 携带内部失败身份的 tool result |
| 最终答案得分 / 幻觉 | `judge` 配置给出的 LLM 评审裁决 |

benchmark 的 SHA-256 覆盖 YAML 源文本以及所有解析后的输入:prompt 文件、
workspace 目录与 replay 日志。摘要写入每个 run,并在 `report`、`validate` 和
HTML 仪表盘中展示,因此 fixture 改动不会悄悄改变结果含义。CLI 选项覆盖另行
记录在 run 的选项字段中。

## CLI

| 命令 | 作用 |
|---|---|
| `dsh eval run benchmark.yaml --out run.json [--trials N] [--concurrency N] [--seed N]` | 执行 benchmark，向 stderr 输出进度并写出 JSON run；覆盖项会写入 provenance |
| `dsh eval report run.json` | 把 run 渲染为 Markdown |
| `dsh eval report run.json --brief` | 省略逐 trial 表格，输出紧凑终端摘要 |
| `dsh eval report run.json --json` | 输出 run 与全部派生区块的 JSON |
| `dsh eval report run.json [--out report.md]` | 把任意报告变体写入文件，而非输出到终端 |
| `dsh eval export run.json [--out trials.csv]` | 把逐 trial 数据导出为安全转义的 CSV |
| `dsh eval dashboard a.json [b.json ...] --out report.html [--metric strictPassAt1]` | 写出独立 HTML 仪表盘或多 run 排行榜（`--metric` 仅用于排行榜） |
| `dsh eval validate benchmark.yaml [--json] [--out file]` | 预检 benchmark 并给出证据质量警告 |
| `dsh eval provenance run.json benchmark.yaml [--json] [--out file]` | 校验 run 的 benchmark SHA-256；不一致时退出码为 1 |
| `dsh eval leaderboard a.json b.json ... [--metric taskSuccess\|strictPassAt1] [--json] [--out file]` | 按池化成功率或含错误的严格通过率排名 |
| `dsh eval gate candidate.json --baseline base.json [--max-drop 0.05] [--max-segment-drop 0.02] [--json] [--out file]` | 回退或超限时让 CI 失败；`--max-drop` 是容许的回退比例（默认 `0` = 任何回退都失败），`--max-segment-drop` 同时对双方共有的 case tag 设限，`--json` 输出机器可读判定 |
| `dsh eval compare base.json candidate.json [--json] [--out file]` | 对比两个 run，给出差值与配对推断 |
| `dsh eval rejudge run.json --out rejudged.json` | 离线重评分已保存的 trace，写入新报告 |
| `dsh eval reproduce run.json benchmark.yaml [--out replay.json] [--json]` | 按基线设置复现；benchmark 摘要变化时拒绝 |
| `dsh eval segments base.json candidate.json [--json] [--out file]` | 按 case tag 对比两个 run 的带符号差值 |
| `dsh eval import codex\|claude-code log.jsonl --out run.json` | 把外部 session 日志导入为单 trial run |

所有只读渲染命令(`report`、`compare`、`validate`、`leaderboard`、`gate`、
`export`)都支持 `--out <file>`,会自动创建父目录;省略时输出到终端。

`dsh eval run` 还支持 `--trials`、`--concurrency`、`--dsh`、`--profile`、`--quiet`、`--allow-external-paths` 覆盖 benchmark 文档；`dsh eval validate` 也接受 `--allow-external-paths`，`dsh eval import` 支持 `--case-id`。第三方 benchmark 默认限制路径范围，只有可信操作者显式传入 `--allow-external-paths` 才放行。

## 路线图

- 按实验组（arm）的配对排行榜
- run 报告与对比的 Web UI

以上均为待办想法；已完成的工作见 [CHANGELOG.md](CHANGELOG.md)，按价值排序的
缺口清单见 [ROADMAP.md](ROADMAP.md)。

## 仓库结构

```
packages/eval/    插件 bundle + CLI 应用 + 测试
scripts/          harness-closure.mjs —— 可选的本地 harness workspace 闭包
```

离线回放使用已安装的 DSH 和本地 `@deepseek-ai/dsh-llm-replay`。仅使用可信的录制记录，回放时仍可能执行工具。

## 发版

改 `packages/eval/package.json` 的 `version` 并在 CHANGELOG 里加一节，然后推同名 tag：

```sh
git tag v0.6.1 && git push origin v0.6.1
```

`.github/workflows/release.yml` 会重跑各道闸门，再通过 **trusted publishing（OIDC）** 带 provenance 发布到 npm，任何机器上都不需要存 token。npm 的 Trusted Publisher 登记（GitHub Actions，workflow 填 `release.yml`）已完成，自 `0.5.0` 起的所有版本均由此发布。账号的第二因子是安全密钥，因此既不存储也不依赖长期 token。

完整发布清单、Trusted Publisher 的精确字段（仅在换发布账号或仓库时需要重配）
与手动 OIDC 身份检查见 [RELEASE.md](RELEASE.md)。

## 参与贡献与反馈

欢迎提交 issue 和 pull request —— bug 报告、benchmark 想法、文档修正和聚焦的代码改动都欢迎。

- **Bug / 功能请求：** 在 [Issues](https://github.com/hccccc01333/dsh-eval/issues) 提交，附上 `dsh-eval` 版本（`dsh-eval@0.6.1`）、Node 版本、`dsh --version`，以及触发问题的命令或 YAML。
- **Pull request：** 请向 [`master`](https://github.com/hccccc01333/dsh-eval/commits/master) 提 PR。推送前跑一遍与 CI 相同的闸门：

  ```sh
  pnpm install --frozen-lockfile
  pnpm --filter dsh-eval run typecheck
  pnpm --filter dsh-eval run test:coverage
  pnpm --filter dsh-eval run build
  pnpm --filter dsh-eval run test:pack
  ```

  `packages/eval/vitest.config.ts` 的覆盖率阈值要求 100%，`test:pack` 会通过真实的 `exports` 映射导入打包后的 tarball。
- **反馈：** 如果 dsh-eval 对你的评测流程有帮助，欢迎 [点个 Star](https://github.com/hccccc01333/dsh-eval?tab=stargazers)，让更多 DeepSeek Harness 用户发现这个项目。

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=hccccc01333/dsh-eval&type=Date)](https://star-history.com/#hccccc01333/dsh-eval&Date)

## 许可

MIT
