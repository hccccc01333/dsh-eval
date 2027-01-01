# dsh-eval roadmap

## Regression · 个人 Agent 回归检测

以下版本号表示 Regression 模块的能力阶段，沿用同一个 `dsh-eval` 包。进度以 `0.6.0` 为准。[当前可用命令](packages/eval/regression/README.md)

| 阶段 | 目标 | 当前进度 | 验收条件 |
| --- | --- | --- | --- |
| V0.1 | 从历史会话中自动提取用户纠正记录 | 已完成。按选定目录增量扫描、去重并记录证据 | 用户选定历史范围后，可增量扫描、去重并回溯原始轮次。区分违反原要求与用户临时改主意，重复扫描不重复收录。 |
| V0.2 | 生成可人工审核、可自动验证的 Benchmark | 已完成。支持逐条编辑、拒绝、确认和原生判分 | 可逐条查看、编辑或拒绝候选。导出的原生 Benchmark 通过 Eval 校验，每条规则均有正反样例。无法等价转换的规则明确标记，禁止静默丢弃。 |
| V0.3 | 接入 DSH Eval，完成真实配置 A/B 测试 | 已完成。真实 headless 配置与本地脚本响应通过 12 次执行验收 | 同一批已审核用例在两套真实 DSH 配置中独立运行。固定输入、初始工作区、重复次数和种子，保留每次执行轨迹，按用例展示变化与运行错误。 |
| V0.4 | 模型、插件、Skill 和项目指令变化追踪 | 已完成。原生运行按轮采集，A/B、历史对比和看板展示变化及未知项 | 每次运行保存脱敏配置快照。比较模型路由、插件版本与启用状态、Skill 及项目指令的内容摘要，标明缺失信息。 |
| V0.5 | 自动选择受影响的测试并定位退化原因 | 已完成。支持离线选例计划、保守回退、逐因素复测与证据分级 | 说明每个选中用例与改动的关联。依赖未知时回退到全量测试。只改变一个因素复测，区分已复现的原因、待验证的线索与证据不足。 |
| V1.0 | 个人 Agent 长期能力档案与持续回归检测 | 已完成。DSH Web 档案支持诊断、可比趋势、手动复测、定时与候选补丁变更检测 | 按能力和时间查看可比的历史成绩、波动与退化记录。支持用户选择触发条件、用量上限、暂停检测并追溯原始证据。 |
| V1.1 | 评测可信度 | 可用 | 追加复测、波动、置信区间和题库风险分别报告。 |
| V1.2 | 被动评测 | 可用，默认关闭 | 指定范围内的疑似失败须人工审核。 |
| V1.3 | 评测总览 | 可用 | 展示同组趋势、能力分布、异常和周报。 |
| V1.4 | 真实任务验证 | 独立工作区及三类产物检查 | 文本逐字比对、单页 HTML 点击与截图、JavaScript 函数多例测试。尚无通用系统沙箱或 Office 专项验证。 |
| V1.5 | 智能裁判 | 可用 | 随机左右顺序，模型换位再判，人工偏好校准并过滤不稳定结果。 |
| V1.6 | 插件与 Skill 体检 | 对照实验可用 | 对比插件开关、工具和 Skill 触发、用量与两开关组合效应，尚无全局自动归因。 |
| V1.7 | 对话时间旅行 | 部分状态恢复 | 当前对话与审核记录按节点回放，可带入前文摘要和已保存初始文件。 |
| V1.8 | 智能配置优化 | 评测范围内可用 | 按执行额度比较方案、验证模型路由、推荐并切换或回滚评测默认值。 |
| V1.9 | 自然语言评测 | 本地规则规划与快捷场景 | 按目标选取领域、配置和评测偏好。核对任务与用量后执行，可追溯配对证据。 |
| V2.0 | Agent 评测中心 | 单配置评测、同任务横向对比、历史记录与复测 | 用内置 6 项任务或自选行为集，在独立 DSH 工作区逐轮验收，异常和失败分开显示，保留实际工具和文件证据。 |

详见[Agent 评测中心](packages/eval/README.zh.md#v20-agent-评测中心)和[评测实验室使用说明](packages/eval/README.zh.md#评测实验室-v14--v19)。

### V0.1 至 V1.0 验收

以“只讨论方案，不要修改文件”为贯穿用例。先从历史会话找回原要求、违规动作和纠正记录，由用户确认后生成可执行用例。分别验证只读回答、直接写文件、写入后恢复原状三种行为。后两种都应判失败，单看最终文件内容会漏掉第三种。

用 `dsh --profile eval ab` 在两套配置中复跑同一批用例。已验证两组系统提示词进入实际请求、write 工具执行及最终文件差异。验收采用本地脚本响应，未比较线上模型质量。V0.4 还核对了实际请求路由、指令插件启停、同名 Skill 正文变化和 AGENTS.md 投影。V0.5 在 3 条用例中选中 2 条，运行 8 次对照、2 次新基线与 4 次单因素复测。仅开启项目指令时复现了精确回复退化。现有 `retest` 使用虚拟工作区，适合验证规则与模型行为。只有真实加载相应插件、Skill 和项目指令后，才能评估这些配置变化的影响。

V1.0 使用 `--track` 登记可信 A/B 输入，在 DSH Web 的「个人能力档案」中查看诊断、筛选能力和复测。检测按 UTC 日预留执行额度，可暂停。历史导入保持只读，执行错误的对照不纳入趋势。

## Eval engine

Prioritized gaps from the reproducibility and scripted-grading audits. Items are
ordered by value / effort; completed work lives in [CHANGELOG.md](CHANGELOG.md).

## Open

- Per-arm leaderboards over paired trials.
- Web UI dashboard for run reports and comparisons (the standalone HTML
  dashboard is the current, dependency-free answer).

## P0 — reproducibility

- ✅ **Make `seed` reach each trial** (done). Trial n now receives
  `DSH_EVAL_SEED = seed + n - 1` in its environment (`runner.ts` spawn env);
  the same base seed drives report bootstraps. Harnesses must read the variable
  for deterministic sampling.
- ✅ **Persist case inputs** (done). `EvalRun.caseInputs` and the report schema
  store each case's `prompt` and optional `answer`, so a report alone carries
  the data `buildJudgePrompt` needs.

## P1 — offline re-judging

- ✅ **`dsh eval rejudge run.json --out ...`** (done). Rebuilds verdicts from
  stored traces, accepts `--judge-model`/`--judge-provider`/`--judge-rubric`/
  `--judge-max-score` overrides (needed because replay runs have no judge
  config), preserves usable prior verdicts on judge outages, and validates
  trace paths stay inside `tempRoot`. Truly offline re-judging with no LLM at
  all would still require recording judge prompts/replies.

## P1 — scripted grading

- ✅ **Check invocation modes** (done). `checkArgv` passes exact argv without a
  shell, `checkShell` is an explicit opt-in for pipes/redirection, and legacy
  `check` now uses a quote-aware splitter shared with `--dsh`. Check processes
  are detached and terminated as a group on timeout. A lingering grandchild
  holding stdio open after its parent exits is now bounded: the runner resolves from `exit` after a short drain grace period instead of waiting for `close` forever.
- ✅ **Deterministic answer grading** (done). `answerRegex` grades the final
  assistant message without a check command or an LLM judge, and is validated
  at load like `toolRegex`.
- ✅ **Structured preflight** (`dsh eval validate --json`).
- ✅ **Richer tool expectations** (done). `tool` stays a substring match;
  `tools` (all), `toolAnyOf`, `toolRegex` (validated at load) and `toolNot`
  combine conjunctively into the same boolean `EvalGrade.toolSelectionAccuracy`.

## Beyond the original audit

- ✅ **Benchmark preflight** (`dsh eval validate`). Parses a benchmark with the
  same loader as `run`, prints a readable summary and warns about configurations
  that would produce weak evidence before any tokens are spent.
- ✅ **Multi-run leaderboard** (`dsh eval leaderboard`). Ranks any number of
  runs by pooled task success with deterministic tie-breaking, gap to leader
  and cost/latency columns; explicitly a screening view before paired
  `compare`.
- ✅ **Case-level paired outcomes.** `compare` and the two-run dashboard name
  the concrete case x trials behind a significant sign test, using the same
  primary metric and capped output for large benchmarks.
- ✅ **Tamper-evident traces.** Recorded SHA-256 digests let offline re-judging
  prove it reads the same evidence the original run harvested.
- ✅ **Significance-gated CI.** `dsh eval gate --require-significance` only
  fails confirmed regressions and closes the gate when evidence is missing or
  underpowered.
- ✅ **Paired statistical power.** `compare` reports the attainable p-value
  floor and required discordant sample size; `validate` warns when a benchmark
  cannot produce enough pairs for a corrected sign test.
- ✅ **Trial-level CSV export.** `dsh eval export` flattens a persisted run for
  spreadsheet and notebook analysis with safe cell escaping.
- ✅ **Statistically guarded leaderboards.** Non-leading rows carry a
  Bonferroni-corrected paired verdict against the leader, separating real gaps
  from ranking noise.
- ✅ **Judge calibration diagnostics.** Full reports and the dashboard now show
  normalized score means for scripted passes/failures, their separation, an
  AUC-style ranking accuracy, and up to five concrete disagreement cases —
  turning a single kappa into an actionable rubric-improvement list.
- ✅ **CI quality gate** (`dsh eval gate`). Compares a candidate against a
  baseline on coverage, task/tool rates, strict pass@1 and normalized judge
  score with one `--max-drop` tolerance; exits nonzero on regressions. Optional
  `--max-cost-increase` / `--max-latency-increase` add relative resource budgets
  so a more expensive candidate also fails. Missing candidate metrics fail
  closed; `--allow-incomplete` relaxes coverage checks.

## P2 — polish

- ✅ Judge/script agreement metric (done). Observed agreement plus Cohen's kappa
  over trials with both a scripted task result and a judge verdict, rendered in
  the full report and as one line in `--brief`.
- ✅ Structured JSON output (done). `validate --json`, `report --json`,
  `compare --json`, `leaderboard --json` and `gate --json` expose the same data and
  verdicts in machine-readable form while markdown/HTML remain human defaults.
- ✅ Live run progress (done). Each finished trial writes one sanitized stderr
  line with 1-based progress, case id, task result and latency; `--quiet`
  keeps scripts that only parse stdout quiet.
- ✅ HTML dashboard (single-run, two-run comparison and multi-run leaderboard).
  `dsh eval dashboard a.json [b.json ...]` writes a standalone, escaped,
  theme-aware page with summary cards, all report blocks, and either a
  comparison table reusing `dsh eval compare` rows or a leaderboard page.
- ✅ **npm Trusted Publishing** (done). `dsh-eval` is configured for GitHub
  Actions OIDC at <https://www.npmjs.com/package/dsh-eval/access> — owner
  `hccccc01333`, repo `dsh-eval`, workflow `release.yml`, no environment.
  Tag pushes publish with SLSA provenance; every release from `0.5.0` onward
  has shipped this way.
