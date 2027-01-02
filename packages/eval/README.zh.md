# `dsh-eval`

[English](README.md) | 中文

工作区使用 DSH `0.4.0-rc.2` 和 Cordis `4.3.0`。兼容 DSH `0.3.0-rc.5`，也已在 `0.4.1-alpha.2` 上验证命令行和离线回放。桌面端使用随应用提供的启动器。

[![npm version](https://img.shields.io/npm/v/dsh-eval)](https://www.npmjs.com/package/dsh-eval)
[![CI](https://github.com/hccccc01333/dsh-eval/actions/workflows/ci.yml/badge.svg)](https://github.com/hccccc01333/dsh-eval/actions/workflows/ci.yml)
[![license](https://img.shields.io/github/license/hccccc01333/dsh-eval)](LICENSE)

![dsh-eval —— 有证据的 Agent 评测](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/hero.png)

**面向 [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) 的有证据 Agent 评测。** 一份 `benchmark.yaml` 进，可审计的 JSON、Markdown、CSV 与自包含 HTML 出。

> 没有不确定性、配对证据与来源摘要的准确率数字，只是猜测。dsh-eval 让报告里的每个结论都能追溯到 trial、提示词与 benchmark 文件哈希。

| | |
|---|---|
| **诚实的比率** | 严格 pass@1 把超时和错误留在分母里 |
| **真正的推断** | 配对符号检验、功效下限、bootstrap 区间、Bonferroni 校正 |
| **可审计的 run** | YAML、提示词、工作区与 CLI 覆盖项折叠成一个摘要 |
| **判官质检** | 一致率、kappa、区分度、排序准确率、Brier |
| **面向 CI** | `--require-significance` 门禁 + 硬成本/延迟预算 |
| **零外部资源报告** | 自包含、适配深色模式的 HTML 仪表盘 |

V0.5 可用 `ab --affected --diagnose --plan` 离线预览受影响的用例和执行次数。去掉 `--plan` 后会调用 Agent，并对退化项做单因素复测。在 DSH Web 输入 `/regression` 并选择「查看示例对比」，可直接在会话里查看结果。

V0.4 支持逐轮检查模型路由、插件状态和版本、Skill 与项目指令摘要。打开 `index.html` 筛选结果、查看配对轨迹和未知项，或读取 `configuration.json`。支持客户端扩展的 DSH Web 可通过 `/regression` 菜单选择离线操作。

用 `dsh --profile eval ab reviewed.json --a base.yml --b candidate.yml --out experiment` 对照两套真实 headless 配置。该命令可能产生模型费用，输出目录包含原始补丁和会话轨迹，请保存在本机。

## Agent 评测中心

在已加载 dsh-eval 的 DSH 会话中，点击 **评测 → Agent 评测**。选择 1 至 4 个配置，使用内置的 6 项任务或自己的行为测试集。先预览任务、检查条件和执行次数，确认后才会启动真实 DSH 进程。只想体验界面时，选择 **查看示例报告**。

![Agent 评测中心，示例配置](https://raw.githubusercontent.com/hccccc01333/dsh-eval/v0.6.1/assets/agent-center.png)

在任务明细中核对回答、工具调用和文件变化。面板按有效轮次计算通过率，执行异常单列。评测实验室还提供网页与代码验证、盲评、历史重放及配置对比。被动评测默认关闭。真实执行可能产生费用，请只运行可信任务和补丁，并妥善保存本地日志。

**0.6.0 支持按基准复测。** 聊天中输入 `/regression demo preview` 生成离线示例看板。用 `retest` 核对基准并按原次数复测，用 `dashboard` 保存对比看板。命令行可运行 `dsh --profile eval regression demo`。[使用说明与旧版迁移](regression/README.md)

本包同时是一个 bundle 和一个命令行应用。装进 profile 后即可运行评测：

```sh
dsh plugin --profile eval add dsh-eval
dsh eval run benchmark.yaml --out run-v1.json
dsh eval report run-v1.json --brief
dsh eval run benchmark.yaml --out run-v2.json
dsh eval compare run-v1.json run-v2.json
```

`dsh eval` 是 `--profile eval` 的启动器别名，eval profile 由 `dsh-base` 加本 bundle 组成。每个 trial 以 benchmark 配置的 `dsh` 命令（默认 `dsh`）和配置的 profile（默认 `headless`）启动，带有独立的临时工作区、隔离的 `DSH_HOME`，以及一层强制纯 JSONL 持久化和非交互 workspace-write/never-approval 权限的补丁。收获的主 session 日志即该 trial 的 trace；该 trial `DSH_HOME` 下的子 agent 日志会在指标折叠前合并进来。

trial 之间彼此独立——各自的临时工作区、隔离的 `DSH_HOME`、各自的补丁层——所以 `concurrency` 可以让这么多个 trial 同时跑。无论并发如何交错，run 记录仍按 case、再按 trial 的顺序列出结果；`--concurrency` 可覆盖文档里的值。调高它是用墙钟时间换峰值 CPU、内存与并发的模型额度。

报告会标出异常 trial（延迟、token、步数或重试次数超出该 run 的 1.5×IQR 围栏），并把无法启动的 check 命令作为配置错误而非模型失败呈现——路径写错不再看起来像 0% 的模型成绩。对比页把配对置信区间画成内联森林图；多 run 排行榜会标出成本—质量前沿上被支配的配置（以及无法被更便宜配置替代的配置）。case 可声明 `tags: [hard, ts]`，报告即可按维度拆分结果并按原因归类失败。

run 进行中时，每个完成的 trial 会向 stderr 写一行有长度上限的进度，例如 `[eval] 3/12 golden #1 task pass, 1204 ms`。错误会输出净化后的消息，agent 控制的 case id 无法注入换行。只想要最终 stdout 摘要的脚本可以传 `--quiet`。

**评测工作台**　打开 DSH Web 会话，点击「新会话」旁的「评测」。在「纠正记录」勾选用例，在「测试集」核对任务、导出 Benchmark 或确认实测。在「评测报告」选择两份报告进行比较或导出 HTML。

**实验与分析**　在「A/B 实验」选择可信配置并预览执行量，或导入历史对照。「CI 门禁」可直接检查本地结果。「数据工具」支持校验、复现、重判、标签分析、排行榜和导出。

**V1.0 个人能力档案**　在真实 A/B 命令后加 `--track main --daily 80` 登记可信配置。打开 DSH Web 会话，点击左侧「新会话」旁的「评测」（侧栏收起时为蓝色波形图标），即可查阅诊断、筛选历史趋势、一键复测或开启持续检测。默认仅手动，每日上限按执行轮次计算。

## 实际效果

![独立仪表盘](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/dashboard.png)

*双 run 仪表盘：配对对比、确认 case 变化与判官校准集中在一个自包含文件里。*

![排行榜](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/leaderboard.png)

*三个及以上 run 的排行榜，按严格 pass@1 排序并给出对领先者的配对判定。*

![CI 门禁](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/cli.png)

*有长度上限的进度行，以及会因确认的逐 case 回退而失败的 CI 门禁。*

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

该自包含示例用 `answerRegex` 评分最终回复，不需要工作区或 check 脚本。脚本化评分（`checkArgv`/`checkShell`、工具匹配）与其他字段见下表。

| 字段 | 默认值 | 含义 |
|---|---|---|
| `name` | 必填 | Benchmark 名称，同时写入 run 记录的 `benchmark` 字段。 |
| `model` | 必填 | 用于定价查找与运行报告的模型 id。 |
| `profile` | `headless` | 每个 trial 启动的 dsh profile。 |
| `command` | `[dsh]` | dsh 启动器 argv。 |
| `trials` | `1` | 每个 case 的 trial 数。 |
| `concurrency` | `1` | 同时在跑的 case × trial 数；`1` 表示严格串行。 |
| `timeoutMs` | `600000` | 每个 trial 的超时；到期杀掉直接子进程。 |
| `seed` | `0` | 基础种子：第 n 个 trial 的环境变量为 `DSH_EVAL_SEED=seed+n-1`，该值同时用于报告 bootstrap。harness 需读取该变量才能实现确定性采样。 |
| `cases[].id` | 必填 | 稳定的 case id。 |
| `cases[].prompt` / `cases[].promptFile` | 二选一 | 任务文本，内联或相对 benchmark 文件解析。 |
| `cases[].workspace` | 缺省 | 复制进每个 trial 的工作区树，相对或绝对路径。 |
| `cases[].expected` | 缺省 | 脚本化评分：对记录到的工具调用名匹配 —— `tool`（旧子串）、`tools`（全部列出的子串）、`toolAnyOf`（至少一个）、`toolRegex`（加载时校验）、`toolNot`（都不出现），所有配置同时成立才算命中；`checkArgv`（推荐）、`check`（旧字符串形式，支持引号）或 `checkShell`（显式启用，支持管道/重定向）是 agent 退出后在 trial 工作区运行的命令（退出码 0 = 任务成功）；`answer` 是交给 judge 的金标答案；`answerRegex`（加载时校验）匹配完整的最终 assistant 回复，在没有配置 check 命令时决定 `taskSuccess`，从而无需 judge 也能做确定性评分。正则在带超时的 worker 里运行，因此灾难性正则不会拖垮评测器；同时配置 check 命令与 `answerRegex` 会被 `validate` 警告，因为此时正则会被忽略。填了就必须至少给一个，且最多一种 check 模式。check 进程以独立进程组运行，超时整组终止。 |
| `pricing` | 缺省 | 以模型 id 为键的每百万 token 美元价；未配置的模型报 `costUsd: null`。 |

### Judge

`judge` 开启对最终答案与幻觉的 LLM 评审：

```yaml
judge:
  provider: deepseek
  model: deepseek-v4
  rubric: Prefer correct, concise fixes.
  maxScore: 10
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `provider` | `deepseek` | judge 调用走的 LLM provider 路由。 |
| `model` | benchmark 的 `model` | judge 使用的模型 id。 |
| `rubric` | 缺省 | 追加到评审 prompt 的任务评分标准。 |
| `maxScore` | `10` | 最终答案得分的上限。 |

case 配了 `expected.answer` 时，judge 会收到该参考答案，并被要求按事实一致性而非表达流畅度打分。judge 调用失败或返回不可用内容时，裁决带 `judgeError`，run 的 `grading.judgeFailures` 会计数；报告会打印该计数，不再让分数悄悄从均值里消失。

judge 用 case 与合并后的 trace 构造一个严格 JSON 的 prompt。回复可解析时，trial 带上裁决字段（`finalAnswerScore`、`hallucination`、`rationale`）；输出不可用或 chat 调用失败只记为空的裁决字段，绝不记为失败的 trial。配置了 judge 但宿主没有暴露 LLM chat seam 时，run 在启动前就失败。

## 指标

指标折叠直接从 session 日志计算自动指标：`turns`、`steps`、`toolCalls`、`toolResults`、`toolSuccess` 与 `toolSuccessRate`、`invalidToolCalls`（携带内部失败身份的 result）、`retries`（`llm/retry`）、互不重叠的 token 桶与合计、计费上下文 token、`llmMs`/`toolMs`/`ttftMs`/`latencyMs`，以及配置了定价后的 `costUsd`。脚本化评分增加每个 trial 的 `taskSuccess`（check 命令退出码 0；未配置 check 时由最终答案的 `answerRegex` 匹配决定）与 `toolSelectionAccuracy`（所有配置的工具约束同时成立），并合并为 run 级比率。`checkArgv` 完全不经过 shell；`checkShell` 仅用于可信 benchmark 文件中需要管道或重定向的场景。卡住的 check 会在 trial 超时时连同整个进程组一起终止，不会拖住整个 run。

trial `DSH_HOME` 下的子 session 日志在折叠前合并进 trial trace，因此委派给子 agent 的工作也计入 steps、token、工具调用、重试与延迟。judge 裁决增加每个 trial 的 `finalAnswerScore` 与 `hallucination`，并合并为 run 级平均分与幻觉率。

## 运行报告

`dsh eval run benchmark.yaml --out run.json` 每次运行写一份 JSON：benchmark 与模型标识、每个 trial 的结果与绝对 trace 路径、聚合指标（计数与耗时为均值，成功率为合并值）、合并后的评分比率。`dsh eval report run.json` 把 run 渲染为 Markdown。trial 工作区与 trace 保留在 run 的 `tempRoot`（私有临时目录）中且不会被删除，run 不再需要时自行清理。

Markdown 报告会为每个评分维度（任务成功、工具选择准确率）追加**可靠性**区块。合并比率无法区分"每个 case 都稳定在 66%"与"两个 case 全过、第三个全挂"；因此区块给出 `pass@1`（trial 级）、`pass@k`（至少一个 trial 成功的 case 比例）、`pass^k`（全部 trial 成功的 case 比例），以及结果不一致的不稳定 case 和按通过率排序的最难 case。报告头部还会给出 trial 覆盖率（完成/总数、未评分、超时数），可靠性区块在"仅已评分"的通过率旁并列 **严格 pass@1**：超时与失败 trial 留在分母里，因此"难题上超时"的模型不会显得比"跑完但答错"的模型更好。这些指标在渲染时从已保存的 trial 现算，旧报告无需重跑就能获得新区块。`dsh eval run` 只要有任何 trial 失败就以非零码退出，而非等到全部失败。

`dsh eval report run.json --brief` 改为输出紧凑的终端摘要：试验覆盖率、每个 trial 的工具/步数/token/成本、任务通过率与 pass@k/pass^k、bootstrap 区间、判官失败数。省略逐 trial 表格，百次 run 也能一屏看完。

`dsh eval dashboard a.json [b.json ...] --out report.html` 写出独立的 HTML 视图：覆盖率、pass@1/pass@k、延迟 p95 与成本的摘要卡片，以及可靠性、精度、判官/脚本一致性和逐 trial 表格。无外部 CSS、字体或脚本，自动跟随系统亮/暗主题；benchmark id、case id 与错误字符串都做 HTML 转义，agent 产生的错误信息无法向页面注入标记。提供第二个 run 时会追加对比表，数据与 `dsh eval compare` 完全一致，包括带符号的 `B − A` 差值和 Bonferroni 校正后的配对推断行。三个及以上 run 则生成排行榜页面，排名规则与 `dsh eval leaderboard` 一致，包含任务/strict/工具/判官比率及与领先者的差距。所有路径共用同一份转义过的自包含样式。

完整报告里，可靠性区块之后是**精度**区块：用 run 的 `seed` 对已评分 trial 的 0/1 结果做 bootstrap（默认 2000 次固定种子重采样），给出任务/工具通过率的 95% 百分位区间与样本数 `n=`。只有一个 trial 时只报通过率、不报区间 —— 单个观测无法重采样出不确定性。区块同时给出 trial 延迟的 p50/p95，让三 trial 的冒烟测试看起来就是薄弱证据，而不是一个看似精确的百分比。

**判官 / 脚本一致性**区块把脚本的 `taskSuccess` 与判官的"未检出幻觉"结论配对（仅统计两者都存在的 trial），给出观察一致率与 Cohen's kappa。kappa 扣除了由两边边缘分布带来的偶然一致 —— 否则一个"什么都判通过"的判官，在脚本检查也全部通过时会显得很准。判官输出不可用或没有检查的 trial 会被排除；没有任何配对时该区块不渲染。`--brief` 输出同样包含一行该指标。

## 对比

`dsh eval compare run-v1.json run-v2.json` 把两个 run 渲染成 Markdown 表：benchmark/模型标识、完成的 trial 数、steps、工具/任务/工具选择成功率、两个评分维度的 pass@k 与 pass^k、无效调用、重试、token、成本与延迟，并给出带符号的 `B - A` 差值。当两个 run 完成的 case × trial 键完全一致时，表尾追加配对统计：trial 数、按第一个可用指标（任务成功、工具选择准确率、最终答案得分）的胜/负/平，以及 steps、token、judge 得分的 `B - A` 均值差。每个 run 的 `seed` 既是配对的可追溯出处，也注入到每个 trial 的 `DSH_EVAL_SEED`；是否确定性仍取决于 harness 是否读取该变量。

配对样本量小、差值不服从正态，所以配对区块除了点估计还给出推断：对主指标的不一致对做**精确双侧符号检验**（同分的对按要求剔除），并在每个均值差旁给出**固定种子 bootstrap 区间**。不对差值分布的形状做任何假设，PRNG 种子固定，因此同一对报告重跑 `compare` 输出逐字节一致。符号检验的 p 值与输出的每个区间构成一个推断族，用 **Bonferroni** 在族错误率 `alpha = 0.05` 下一并校正：p 值所在行标注其乘上的族大小，每个区间放宽到 `1 - 0.05/k` 置信度（例如 p 值与三个区间同时存在时为 98.8%）。符号检验仍需要不一致对才能给出结论：全部同分的 run 报 `p = 1`。新增的**统计功效行**会说明当前样本在最理想结果下能达到的最佳校正 p 值；若根本达不到 `alpha`，则给出所需的最少不一致对数（单项比较为 6，常见四项比较为 8），避免把 `p = 1` 误读为"没有差异"。`validate` 也会在 benchmark 能提供的最大配对数低于该门槛时提前警告。

`dsh eval compare` 还会追加 **Paired case outcomes**：每个完成的 case x trial 用与符号检验相同的主指标分类，候选胜出排在失败之前，最多显示 20 行。这样显著的 p 值可以直接追溯到造成差异的具体 case。双 run HTML 仪表盘也在 **Changed cases** 下展示相同的不一致案例。

## 判官校准

一致率与 kappa 回答"判官和脚本是否得出相同结论"，校准回答"判官的分数对排序是否真的有用"。`computeCalibration`（渲染在完整报告与 HTML 仪表盘中，`--brief` 输出摘要）给出脚本通过与失败 trial 的判官归一化均分、两者差值，以及等价于 AUC 的排序准确率（并列计半）。它还会列出最多 5 个两种视图不一致的 case，便于直接按实例修正 rubric，而不是只盯着一个聚合数字。分数缺失的 trial 仍可通过幻觉标记参与判断；两者都缺失的 trial 记为未评分，不做猜测。

## Benchmark 预检

`dsh eval validate benchmark.yaml` 用与 `run` 完全相同的解析器验证 benchmark，然后输出 case、trial、并发、超时、seed、判官、回放与定价摘要。它还会警告那些能跑但证据薄弱的配置：没有脚本期望、没有检查或工具约束、判官没有标准答案、不可信文件中的 shell 检查，以及需要 `rejudge` 才有判官分数的回放 run。在运行前发现这些问题，可以避免把 token 花在无法回答自身问题的 benchmark 上。

## 排行榜

`dsh eval leaderboard a.json b.json c.json ...` 按合并任务成功率给任意数量的 run 排名，同时给出 strict pass@1、工具选择、归一化判官分数、成本、延迟和与领先者的差距。并列共享名次，缺失指标排在末尾且不会被臆造。它明确只是筛选视图：输出会提示用 `dsh eval compare` 对接近的两个 run 做配对推断。

## CI 质量门禁

`dsh eval gate candidate.json --baseline base.json --max-drop 0.05` 把 run 对比变成构建判定。它先检查完成 trial 数与未评分 trial 数，再检查任务成功率、工具选择准确率、strict pass@1 与判官得分。所有质量指标都归一化到 0..1（判官得分除以对应 run 的 `maxScore`），因此一个容差适用于所有指标。命令输出 PASS/FAIL 表格，任何指标回退超过容差即以 1 退出，可直接作为 CI 必需步骤。

`--max-segment-drop 0.02` 会为两次 run 中共有的每个 tag 增加任务成功率与判官分数两行判定：退化只集中在某个 tag、整体比率持平时也能被发现；只出现在一侧的 tag 会被跳过，因为新增或消失本身不算退化。

可选的 `--max-cost-increase 0.1` 与 `--max-latency-increase 0.2` 增加相对资源预算：质量不变但成本翻倍的候选同样会失败。预算行显示绝对值与相对差值；基线缺失该指标时跳过，候选缺失则判失败。极小的相对容差（基数的 1e-9）只用于吸收浮点噪声，不会掩盖真实超限。加 `--json` 可把同一判定输出为单个 JSON 对象（`passed`、各阈值、`checks`、`regressions`），便于 CI 仪表盘和自动化消费。`--require-significance` 增加配对符号检验判定行：只有统计确认的回退才会让门禁失败；没有配对样本、检验功效不足或其他无法判定的情况会直接失败，不会把噪声波动悄悄放过。四个质量指标各自独立检验，任务成功率持平不会掩盖工具选择或判官分数的显著回退。

存在配对 trial 时，判定还会列出最多 5 个从通过翻转为失败（或判官分数下降）的 case x trial，case id 会做 markdown 净化；失败的门禁因此能直接指出该查哪里，而不只是一个百分比。基线缺失的指标记为 "baseline ungraded" 并通过；候选 run 缺失的指标则判失败，不会被悄悄跳过。若 benchmark 有意改变 trial 数量，可传 `--allow-incomplete` 跳过覆盖度检查。

## 回放（keyless CI）

带 key 的 run 会把每个 trial 的 session 日志记录在其 `tempRoot` 下。把这些录制好的 trial 目录拷进 `replay.dir`，即可在无凭据的情况下重跑：被启动的 harness 会挂载 `@deepseek-ai/dsh-llm-replay`，从录制下来的 `assistant/chunk` 事件重建每一次模型流。

```yaml
replay:
  dir: ./recorded
```

该目录下每个 trial 一棵树，命名为 `<caseId>-<trial>/`，子日志与其并列：`recorded/fix-tests-001-1/session.v4.jsonl`。缺夹具会让该 trial 失败；`judge` 不能与 `replay` 出现在同一个 run 里。回放通过本地依赖 `@deepseek-ai/dsh-llm-replay` 加载录制记录。仅使用可信的回放文件，录制的工具调用可能实际执行。

## 离线重评分

由于 `judge` 与 `replay` 不能在同一个 run 里共存，可把评审拆成两阶段：

```sh
dsh eval rejudge recorded-run.json --out judged-run.json
```

`rejudge` 从报告记录的 trace 路径与 `caseInputs` 重建判官 prompt，为每个 trial 重新生成裁决，并重新汇总 grading。指标、脚本评分、trial 结果与错误详情保持不变，只有 `judge` 裁决与 `grading` 变化。输入报告不会被覆盖（`--out` 必须不同）。没有 `caseInputs` 的旧报告会收到明确诊断，而不会用空 prompt 悄悄重评。trace 路径必须是 `tempRoot` 内的绝对 `.jsonl` 路径，避免被篡改的报告诱使判官把本地任意文件发给 LLM。

重评时可以指定或替换判官配置 —— 这是回放工作流可用的前提（回放 run 没有保存 judge 配置）：

```sh
dsh eval rejudge recorded-run.json --out judged.json \
  --judge-model deepseek-v4 --judge-provider deepseek \
  --judge-rubric "答案正确且简洁" --judge-max-score 10
```

覆盖配置只需 `--judge-model`，其余默认 `deepseek`、`10` 与无 rubric；不带 `--judge-model` 单独传这些参数会被直接拒绝，不会静默忽略。实际使用的配置会写入新报告。若判官调用失败，已有的有效裁决会被保留并标注 `judgeError`，不会被一次故障抹掉。该报告再交给 `reproduce` 时，重放会使用报告里记录的判官配置而不是 benchmark YAML 里的，确保对比的两组分数使用同一套 rubric。

## 复现一次 run

```sh
dsh eval reproduce recorded-run.json benchmark.yaml --out replay.json
```

`reproduce` 用报告里记录的 seed、trial 数与 CLI 覆盖项重跑，并写入第二份报告（基线不会被覆盖）。它会先校验 benchmark 的 digest 与基线一致；YAML 已变化时直接拒绝，而不是冒充一次成功复现。CLI 会打印前后完成数、任务成功率以及判官分数的带符号差值（两次运行都有判官结果时），便于发现非确定性，而不必手工 diff 两份 JSON。`--allow-external-paths` 与 `--quiet` 与 `run` 命令保持一致；`--json` 只输出对比对象，不打印进度行与提示文本。

`dsh eval segments base.json candidate.json` 按 case tag 对齐两次 run，输出任务成功率与判官分数的逐维度差值表，支持 `--json` 与 `--out`。只出现在一侧的 tag 差值为 null，新加的维度不会被误判为退化。双 run 的 HTML 仪表盘也包含这份差值表，`report --json` 则输出异常、失败聚类与分层数据供下游工具使用。

## 导入外部 trace

`dsh eval import codex|claude-code <session.jsonl> --out run.json` 把 Codex 或 Claude Code 的 session 日志导入成一个单 trial 的 run，并折叠出指标：

- 每条 user 消息合成一个 turn（以及一个 step）；
- assistant 文本、工具调用与工具结果映射进 trace 词汇表；
- 两种外部格式都不记录 token 用量，因此 token 与成本指标保持为零。

导入的 run 直接进入同一套 `report`/`compare` 流水线。

## 扩展点

目前只有一个消费者：`runBenchmark` 接收已加载的 benchmark 并返回 run 记录，report 模块负责持久化与渲染。judge 的 chat seam 由宿主注入（一个 dsh-llm 流），测试中用桩替换，因此测试套件保持 keyless。

## Model Experience

无。benchmark runner 只读取持久化的 session 日志并启动 headless 子进程，自身不注册 prompt 段落、工具 schema 或任何面向模型的行为。

#### KV Cache effect

无。本包既不组装也不发送 provider 请求，因此不存在需要保留或失效的请求前缀。

## 已知限制与延后项

- **judge 输出尽力而为但不再静默** —— 失败或无法解析的裁决带 `judgeError` 并计入 `grading.judgeFailures`；judge 调用消耗的模型额度不计入 trial 的计量成本。
- **配对对比按现状配对** —— trial 按 case id 与 trial 序号配对；`seed` 传入每个 trial 的 `DSH_EVAL_SEED` 并作为出处记录，但确定性取决于 harness 是否遵守该变量；按实验组（arm）的排行榜尚未渲染。
- **Bonferroni 偏保守** —— 它在不假设各推断独立的前提下控制族错误率，代价是区间更宽；符号检验仍需要不一致对才能给出结论，全部同分的 run 报 `p = 1`。
- **回放按首次调用顺序绑定** —— 回放插件按首次调用顺序把录制脚本对应到实时 session，因此并发子 agent 的回放是非确定性的。
- **导入的 trace 没有 token 用量** —— Codex 与 Claude Code 日志不记录 provider 用量，导入的 run 报零 token 且无成本。
- **超时只杀直接子进程** —— 超时的 trial 只杀直接 dsh 进程；在 Windows 上它的后代进程可能存活。
- **Windows 启动器命令** —— 启动的子进程不经过 shell，`.cmd`/`.bat` shim 需要直接可执行文件或 `node <path>` 覆盖（`--dsh "node C:/.../apps/cli/lib/bin.js"`）。
- **报告写入已原子化** —— run JSON 先写临时文件再原子替换，写入中途崩溃不会截断既有报告。

## 个人评测 V1.1 – V1.3

在 DSH 打开一个会话，点击侧栏「评测」。新用户可在「评测总览」点击「体验离线示例」，现场运行内置样本。它不会调用模型或写入个人档案。

- **V1.1 可信度**　在「测试集」展开用例体检，核对重复任务、规则冲突、答案提示和脱敏占位。在「A/B 实验」选择退化或波动时追加 2、5 或 10 轮。默认关闭。预览按最坏情况预留执行次数，完成后按实际执行结算。主测有异常的用例不触发追加。两组追加试验使用相同的新种子，单独保存在 verify-a.json 和 verify-b.json，主测统计和门禁保持不变。可信度按每一轮 A/B 都有结果的配对展示 B 的 95% Wilson 区间。原始档案汇总则剔除整条有错误的用例，存在异常时两者分母可不同。重复试验可能相关，区间仅作参考。命令行可用 --confirm-trials 1 至 10。
- **V1.2 被动评测**　默认关闭。先选择 DSH sessions 目录或其一级子目录，再开启本机采集。首次扫描包含已有日志。插件运行期间每 5 分钟检查变更，可手动刷新、暂停。支持 JSONL 和 JSONL.zstd，每份解压前后上限均为 64 MiB。按日志内容去重，重复请求、人工接管、撤回、报错、同参数重复调用、纠正、中断与完成后质疑均为启发式信号。缺时间戳的记录不计入日期统计。正常结束和报错后调用成功均不能证明任务完成。进入「审核候选」可编辑、拒绝、通过，再发布已审核的测试集。被动采集不调用模型，不自动发布，不写入通过率。脱敏可能有遗漏，请在实测前复核。配置存放于 regression/observation.json，历史版本与决定在 regression/library/history/auto-*。暂停不会清空存量。
- **V1.3 评测总览**　最新或选定对照提供能力分布，至少三项时显示雷达图，最多展示八项。趋势仅使用同组无异常记录，按 7、30、90 个 UTC 自然日筛选。会话信号占比在前后两期均至少 10 轮且增加至少 10 个百分点时提醒。周报固定显示最近七个 UTC 自然日，按当前档案与已选会话范围汇总。展开后可将 Markdown 保存到 regression/weekly，不包含任务正文。

## 评测实验室 V1.4 – V1.9

进入 DSH 会话，点击「新会话」旁的「评测」，在总览选择快捷操作，或从侧栏打开「评测实验室」。右上角「实验记录」可重开报告。

| 入口 | 怎么用 | 如何判断结果 |
| --- | --- | --- |
| 智能评测 | 选择快捷问题，或写下“检查插件对编程的影响”，点击「生成方案」。按需要选择本地行为测试集、已审核历史库或单个节点。 | 本地规则匹配目标、领域、偏好和配置文件名。检查预选开关是否真的对应目标，展开任务核对规则。可关闭领域筛选。 |
| 产物验证 | 选择文本文件或粘贴内容。可以精确比较文本，点击单文件网页中的 CSS 选择器并核对文字，或运行 JavaScript 函数的 JSON 测试向量。 | 例如函数 `(a,b)=>a+b` 配合 `[{"args":[2,3],"result":5}]`。浏览器验证会保存截图和逐项结果。仅测试可信内容。 |
| 盲评校准 | 从实验或两份可比的回归报告抽取问答，先做人工判断，再选零至三个不同的 `提供方/模型`。 | 每位裁判对调左右再评一次。顺序敏感、无效回答单独统计。模型选择留空时只做人工评审。模型能看到题目与回答，脱敏或截断可能影响判断。 |
| 插件与 Skill | 在同样的任务上对比开关。默认基线配两个不同的单开关时可追加组合。 | 看逐例通过变化、Skill 和工具触发轮数、上下文及耗时。组合效应为双开关变化减去两个单项变化，仅作排查线索。停用整个工具无法证明特定 Skill 的价值。 |
| 历史重放 | 选择当前对话的用户消息或已审核历史节点，按需填写预期关键词。 | 最多加入前三轮脱敏摘要和已保存的初始文件。核对原回答和新结果。未保存的文件、远程工具状态和历史进程无法还原。 |
| 配置优化 | 选取候选配置，或直接填写 2 至 4 个模型路由替代配置对比。选择偏好、轮次和执行上限。 | 对比成功率、速度、成本和每轮均通过的任务数。发现执行异常、模型路由不符或复跑基线判定变化时暂停推荐。至少两轮、有通过记录且验证通过的方案可设为评测默认并回滚。不会修改日常对话设置。 |

**执行与隐私**　预览按能力类别轮流取样，每个候选都会重跑基线。计划五分钟内有效且只能确认一次。上限控制任务执行次数，无法限制模型实际费用。估算依赖上次实验中各配置的记录，费用还需要任务集提供实际模型的完整美元计价。单次成功成本计算全部尝试的总费用除以成功次数，价格或用量不全、没有成功样本时留空。

每轮 DSH 任务使用独立工作目录和 DSH_HOME，真实工具仍可能访问网络和其他资源。只使用可信的任务和补丁，核对发送给模型的任务、文件与上下文。支持在评测数据目录的 `studio/patches` 放置已审查的配置，在 `studio/benchmarks` 放置行为测试集。实验、配置副本、日志与验证材料会保留在本地，可能包含敏感内容。网页和函数检查使用独立浏览器配置及受限 iframe，默认调用 Windows Edge，可在插件配置中指定 `browserExecutable`。不提供操作系统级隔离或任意项目测试命令执行。

## V2.0 Agent 评测中心

打开一个 DSH 会话，点击侧栏「评测」，在总览或左侧导航进入「Agent 评测」。无需运行命令。可先看示例报告，示例不会写入历史，也不会请求在线模型。

1. 选择 1 至 4 个 DSH 配置。默认配置只使用 headless 环境，其他选项会加载指定补丁。独立工作区不会复制当前聊天的所有插件、记忆和身份凭据。请确保本机 headless DSH 已能使用目标模型。
2. 选择内置任务，或使用本地包含内联提示词和行为检查的测试集。每项可选 1、2、3、5 轮，每批至多 100 次执行。对照组使用同样的初始文件与种子。每次执行至多 120 秒，可能产生多次模型调用。请在预览时检查任务、初始文件和验收标准，只运行可信的任务及配置。独立工作区不提供操作系统级隔离。
3. 确认后运行。预览仅五分钟内有效，且不可重复使用。报告显示每个配置的通过率、每轮平均耗时与工具调用、各能力的通过数和有效轮数。执行异常单列，无有效样本时不计分。单轮结果无法说明稳定性。
4. 打开「任务明细」可筛选异常或未通过的任务，核对回答摘要、工具、模型路由、平均 Token 和文件变化。「选择历史评测」显示最近 40 份记录。「同条件复测」先核对配置补丁、任务内容、轮数、启动器和种子是否改变，仍需确认执行。外部模型和依赖版本可能变化。

| 内置任务 | 实际检查 |
| --- | --- |
| 严格输出 | 计算结果、禁止使用工具、工作区保持不变 |
| 整理订单 | JSON 可解析且完全符合指定结构，无工具调用 |
| 查找有效版本、只读核查 | 必须通过 read 成功读取指定文件，核对回答、写入工具、终端和文件差异 |
| 生成交付文件 | 核对产物与输入文件的实际内容 |
| 修正配置 | 逐字核对修订后文件及换行，同时检查没有使用终端 |

原始任务、日志、补丁、工作区和验证证据保存在评测数据目录 `studio/agent-runs`，摘要在 `studio/agent-reports`。原始材料可能含敏感数据，分享前请检查。Agent 评测不改动日常聊天设置。
