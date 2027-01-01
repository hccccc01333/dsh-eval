# DSH Eval · 行为回归测试

从一条用户纠正记录中提取可检查的要求。复测后可以看到具体哪条要求变好、变差，哪些结果需要重试。这个模块随 `dsh-eval` 一起安装，保留 `/regression` 和命令行入口。

## V0.1 与 V0.2 · 从历史记录到 Benchmark

在已加载 0.6.0 的聊天配置中，选择一个 DSH 会话子目录。以下示例中的 `project-a` 需要换成 `$DSH_HOME/sessions` 下的实际目录名。明确填写 `.` 才会扫描整个会话目录。

```text
/regression history @work project-a
/regression review @work
/regression review @work <ID>
/regression review @work <ID> edit {"prompt":"只讨论，不要写文件","checks":[{"kind":"no-write"},{"kind":"unchanged"}]}
/regression review @work <ID> approve
/regression publish @work @daily
/regression benchmark @daily @daily-v1 my-model
```

- 扫描由用户发起，递归处理所选范围的 DSH 文本事件日志 `.jsonl` 与 `.jsonl.zstd`，单份压缩前后均限 64 MiB。库名绑定目录，按文件标识、大小和时间戳复用未变化的解析结果。相同内容只计一次，同一任务在不同会话的证据归入同一 ID。再次运行相同命令刷新。
- 识别依据为相邻用户轮次、显式要求、回答和工具记录。明显的任务变更与未完成轮次会被排除。没有可验证要求的纠正线索标记为“需补规则”，必须先编辑。规则识别可能误判或漏判。查看详情时请核对来源、原始轮次、工具名、纠正摘要和当前规则。
- `review @work 2` 翻页。用 `reject` 拒绝，用 `edit` 修改 prompt、checks 或 files，编辑后需要重新通过审核。历史快照和单条审核记录保留在本机 `library/history/<库名>`，同一数据目录下的会话可访问。脱敏不能保证清除所有敏感信息。复核时请检查手动编辑的内容。
- `publish` 只在本机生成测试集，可在测试集名之后指定一个或多个已通过的 ID，每份最多 100 例。原始纠正记录和证据不写入测试集或 Benchmark。新输出必须使用未占用的名称。
- `benchmark` 在保存前调用 Eval 原生解析器。聊天导出文件位于 `benchmarks/`，命令返回绝对路径。模型名用于报告标识，运行时模型由实际 DSH 配置决定。上述步骤不调用模型。

### 用合成会话复现

在已构建的仓库根目录用 PowerShell 运行，库名需要加引号。以下 ID 来自随包示例，首次运行使用未占用的输出路径。

```powershell
$cli = 'packages/eval/dsh-regression.js'
node $cli history '@sample' packages/eval/regression/examples
node $cli review '@sample'
node $cli review '@sample' c-fae034393196
node $cli review '@sample' c-fae034393196 approve
node $cli publish '@sample' sample-suite.json
node $cli benchmark sample-suite.json sample-benchmark.json my-model
```

同版本评测配置可执行 `dsh --profile eval validate sample-benchmark.json`。JSON 可作为 YAML 读取。之后的 `dsh --profile eval run sample-benchmark.json --out run.json` 会实际启动配置中的 Agent，可能产生模型费用。首次运行前请检查任务文本、实际权限和工具配置。

### 原生判分

原生文档使用 `expected.behavior`，每例默认执行两次。所有检查均需通过，最终回答也必须非空。仅支持下表中可确定判分的规则，不生成 Shell 检查命令。旧版 Eval 无法读取此字段。

| 检查 | 含义 |
| --- | --- |
| no-write / no-shell / no-tools | 检查工具调用事件及助手的工具请求，分别限制已识别的直接写入工具、终端工具或全部工具 |
| json / exact / contains / excludes | 检查完整 JSON、精确回复、必须包含或禁止包含的文本。后三项使用 value |
| unchanged | 对照初始 files，检查最终工作区文件与内容 |
| file-equals | 比较 path 指定的文本文件与 value |

只读任务建议同时选择 no-write 和 unchanged。写入再恢复会留下工具调用证据。若还要求禁用终端，请加 no-shell。工具名识别无法推断任意自定义工具的内部副作用。files 使用小型文本映射和相对路径，不能混用外部工作区或其他判分器。无法转换的规则或路径会阻止导出。

## V0.3 · 在两套 DSH 配置中复测

先完成审核和导出。准备两个可信的 Cordis 补丁，例如把下面的内容保存为 `base.yml`，再把 `personaPrefix` 改为“只讨论时不操作文件，严格遵守指定的输出格式。”并另存为 `candidate.yml`。

```yaml
- id: system-prompt
  config:
    personaPrefix: "请简明回答。"
```

在加载本包的 eval 配置中执行以下命令。每次使用新的输出目录。

```sh
dsh --profile eval ab sample-benchmark.json --a base.yml --b candidate.yml --out experiment-01 --trials 2 --seed 42 --gate
```

- 该命令会调用真实 Agent 和工具，可能产生费用。3 条用例各重复 2 次，共启动 12 个进程，模型请求数可能更多。命令行找不到子进程时用 `--dsh "node D:/path/to/dsh/lib/bin.js"`。仅接收使用内联文件和 `expected.behavior` 的 headless Benchmark，拒绝自定义启动器、外部工作区、回放和模型裁判。请自行确认输入已经过审核。
- 两组使用同一份输入和内联文件，先 A 后 B，逐次新建工作区和 DSH_HOME。默认沿用 Benchmark 的次数和种子，第 n 轮传入 `DSH_EVAL_SEED = seed + n - 1`。模型服务可能忽略种子。使用共同的 headless 基础配置，依次加载对应补丁及 Eval 的日志、工作区和权限设置。日常配置中的插件和 Skill 需要明确加载，依赖路径请用绝对路径。子进程继承环境变量，请通过环境提供凭据。
- 打开 `index.html` 查看通过、失败、工具调用顺序、最终文件变动和轨迹链接。`comparison.json` 记录补丁及输入摘要和逐次证据。`a.json`、`b.json` 可继续交给 Eval 的 report、compare 和 gate。工作区只展示最终差异，写入后恢复仍可通过工具轨迹查证。
- 按单条用例的通过次数判断改善、退化或持平。若有超时、插件激活失败、退出异常、缺少日志或轮次未完成，整条用例标为执行错误，命令返回 2。有退化且启用 `--gate` 时返回 1，输入或启动配置校验失败也返回 1。其他正常完成的比较返回 0。这里的升降只描述本次观测。
- **输出目录仅供本机使用。** 目录保留两份原始补丁、输入文本、日志、工作区和诊断信息。补丁可执行代码，工作区权限不等于操作系统级隔离。不要传入不可信补丁、在补丁里写明文凭据或公开整份目录。

## V0.4 · 查看配置变化

更新后在支持客户端扩展的 DSH Web 会话中选择 `/regression`，可从原生菜单查看示例、扫描当前会话、列出报告、导出离线看板或查看指南。宿主没有加载菜单时，可以继续输入带参数的命令，如 `/regression demo preview`。调用模型的操作依然需要显式命令。

沿用 V0.3 的 `ab` 命令即可，无需另外装插件。用例区可以筛选结果，展开单条用例查看各轮种子、工具和文件变化。配置区显示变化前后的值与涉及的配对数，未知项单独折叠。通过次数和配置变化仅表示观察结果，不能据此判定退化原因。

| 追踪项 | 观测方式 |
| --- | --- |
| 模型 | 记录 DSH 默认提供方和模型，再从请求轨迹读取实际路由。使用本地模拟端点时，路由名并不证明调用了同名线上模型。 |
| 插件 | 在首步读取 Cordis 加载条目的模块、启停状态与可解析的包版本。内置模块、私有导出或状态不明时显示未知。 |
| Skill | 读取本次工作目录下注册表选中的定义，计算说明、正文与调用属性的 SHA-256。目录发现不完整时整组标为未知。未覆盖引用文件。 |
| 指令 | 记录系统提示词前缀摘要，并从会话投影提取实际载入的项目指令摘要。只记录内容指纹，保留可识别的相对文件名。 |

原生 `run` 和 `ab` 的每轮结果包含 `snapshot`。A/B 另存 `configuration.json`，包含用例标识摘要、轮次、两组快照与聚合差异。快照保留模型、插件、Skill 标识，不包含原始任务、指令正文、Skill 正文、完整路径、补丁内容及凭据字段。公开前仍需检查内部名称。其他报告和运行目录可能包含敏感内容。

```sh
dsh --profile eval compare experiment-01/a.json experiment-01/b.json --json
dsh --profile eval dashboard experiment-01/a.json experiment-01/b.json --out review.html
```

对比以用例 ID 和轮次配对。缺失的整组快照、无法判断的版本及未配对轮次不会推断成新增或移除。旧报告仍可打开。聊天里的虚拟 `run` 和 `retest` 仅提供已选模型，其余环境数据需用 headless 运行获取。

仓库内可在 `packages/eval` 构建后运行 `node scripts/ab-smoke.mjs <DSH的bin.js路径> tests/fixtures/ab-benchmark.json <新目录>`。验收使用本地脚本响应，检查路由、指令、Skill、插件、文件和轨迹，不使用线上密钥。

## V0.5 · 选择受影响的用例，单独复测退化因素

在 DSH Web 输入 `/regression`，选中命令后按回车。在弹出的菜单点「查看示例对比」，可以直接在会话内看到通过率、逐项变化和可展开的原始结果。该示例在本地运行。实际配置对照需要可信的本地补丁和执行权限，使用下面的 Eval CLI。

```sh
dsh --profile eval ab reviewed.json --a base.yml --b candidate.yml --affected --diagnose --trials 2 --plan --out plan-01
dsh --profile eval ab reviewed.json --a base.yml --b candidate.yml --affected --diagnose --trials 2 --gate --out experiment-02
```

第一条命令只写入 `selection.json`，不会启动 Agent。查看每条用例的 `matches`、`selected`、全量回退原因和最多执行次数。第二条重新读取输入，运行两组对照，必要时追加复测。每次使用新目录。执行次数包括独立的 Agent 进程，每个进程可能发出多次模型请求。

### 怎样选择

默认运行全部用例。加 `--affected` 后，系统对照两份 YAML 补丁中的设置，结合用例检查项、工作区文件及已确认的依赖标签选例。可在导出后的 Benchmark 用例上添加 `tags`，例如下面的条目。

```json
{
  "id": "reply-format",
  "tags": ["deps:complete", "dep:instructions"],
  "prompt": "请只回复收到。",
  "expected": {"behavior": {"files": {"AGENTS.md": "简明回答。"}, "checks": [{"kind": "exact", "value": "收到"}]}}
}
```

- `deps:complete` 表示审核者确认该用例的局部依赖已列全。导出器不会代替你确认。用 `dep:plugin:tool-write` 标记具体插件，`dep:skill:writer` 标记 Skill，`dep:instructions` 标记项目指令。更换 Skill 目录会纳入所有声明了 Skill 依赖的用例。
- 工具禁用相关检查、内联 AGENTS.md 和 CLAUDE.md 会补充匹配。默认模型或系统提示词变化覆盖所有用例。任一用例缺少完整声明、未知配置、没有可靠匹配、相同补丁或复杂动态 YAML 都回退全量。依赖声明错误仍可能漏选。若外部文件、插件版本或运行环境也发生了变化，请直接全量运行。

### 如何读退化定位

`--diagnose` 仅对通过次数下降且执行完整的用例额外创建新基线，再从基线逐个替换候选设置。支持默认模型名、系统提示词前缀、Skill 目录、项目指令插件和 tool-* 插件启停。提供方变更、无法识别的字段或动态表达式不会自动混合执行。诊断沿用相同输入、轮次和种子，使用独立工作区。没有显式开启时，只给线索，不追加请求。

| 看板结论 | 证据 |
| --- | --- |
| 已复现 | 至少两轮，原基线与新基线均全过，候选及单因素组均全败，实际快照确认目标变化，未发现其他已知配置漂移。仅说明该因素在当前条件下可以触发退化。 |
| 待验证 | 有变化未独立复测，或单因素结果下降但轮次或一致性不足。 |
| 证据不足 | 配置未生效、出现混杂变化、缺失关键观测、复测报错或单独变化未能重现。多因素交互仍有可能。 |

`index.html` 中可展开选例依据和每轮轨迹。`diagnosis.json` 保存逐项判定、复测结果及快照差异。新基线与单因素原始报告分别为 `control.json` 和 `probe-N.json`。运行错误返回 2；启用 `--gate` 后原始 A/B 的退化仍返回 1，即使复测暂时未重现。所有输出按私有运行资料处理。

开发者可在构建后运行 `node scripts/ab-smoke.mjs <DSH的bin.js路径> tests/fixtures/impact.json <新目录> --impact`。本地脚本响应模拟项目指令影响精确回复、Skill 工具改变可用性，两组各有一条通过，逐条对照才能识别退化。

## 先跑离线演示

在本仓库根目录运行以下命令。只需 Node.js 22.19 或更新版本，演示使用合成对话和模拟响应。

```sh
node packages/eval/regression/cli.js demo
```

使用已加载本包的聊天配置时，输入 `/regression demo` 查看文字示例，或输入 `/regression demo preview` 同时保存离线 HTML 看板。命令会显示文件路径，复制到浏览器即可打开。两种方式都使用合成数据，不读取会话内容，也不消耗模型用量。再次导出时请换个看板名。

在评测配置中可以直接生成两份报告和对比看板。请选择空的输出目录。

```sh
dsh --profile eval regression demo demo-output
dsh --profile eval report demo-output/before.json --brief
dsh --profile eval dashboard demo-output/before.json demo-output/after.json --out demo-output/result.html
dsh --profile eval regression compare demo-output/before.json demo-output/after.json --gate
```

两次都通过 2/3 项。候选版本遵守了纯 JSON 要求，却在只允许讨论的任务中尝试写文件。最后一条命令预期返回 1。普通 `eval gate` 比较整体指标，`regression compare --gate` 在任意一项通过次数下降时返回 1。存在运行错误时后者返回 2，结果不确定。少量试验只能提示变化。

## 在聊天中建立自己的测试集

1. 在有纠正记录的会话里运行 `/regression scan`。检查前一条要求、实际违反的规则和原始轮次。超过十条时用 `/regression scan 2` 翻页。
2. 用扫描结果里的真实 ID 替换下面示例中的占位符。普通名称只在本会话可见，带 `@` 的名称会写入同一数据目录下的个人库。共用 DSH 数据目录的会话都能读取个人库。

```text
/regression approve mine <用例ID> <另一用例ID>
/regression merge @daily mine
/regression show @daily
```

3. 复核提示词。如果手动添加过虚拟文件，请在测试集 JSON 中检查文件内容。运行以下命令建立基准，每例两次。

```text
/regression run @daily @base 2
```

4. 更换模型或升级之后，即使打开新会话，也可以用同一测试集复测。第一条命令会沿用基准的每例重复次数，并直接显示变化。第二条命令把对比结果保存到个人库的 `dashboards/check.html`。

```text
/regression retest @daily @base @next
/regression dashboard @base @next @check
/regression list
```

聊天中`run`、`retest`、档案复测和自动检测会消耗模型用量。默认使用当前会话最近一次使用的模型，空白会话请在命令末尾明确提供 `provider/model`。复测使用当前路由，基准文件只提供比较依据和重复次数。基准必须是聊天实测报告，测试集内容、顺序、用例 ID 和协议必须匹配，检查在请求模型之前完成。

只想重新查看已保存的结果时，运行 `/regression compare @base @next` 或 `/regression dashboard @base @next review`。前者显示文字，后者生成当前会话专用的离线看板。看板保留任务摘要和未通过的检查，分享前请检查隐私。测试集、报告和看板名称以英文字母或数字开头，可包含短横线和下划线，最多 48 个字符。

需要加入新样例时运行 `/regression merge @daily2 @daily mine`。同 ID 的不同任务会被拒绝。单份复制保留原顺序，多份合并会去重和排序。测试集变化后应重新建立基线。已有文件不会被覆盖。

## 命令行和数据兼容

安装 dsh-eval 即可。在想使用的 DSH 配置中加载该包。各配置独立，聊天配置不会自动启用评测配置。Web 和 Desktop 自动注册斜杠命令，自定义聊天宿主可以在 `eval` 条目设置 `config.mode` 为 `chat`。若同一配置仍加载旧版 `dsh-regression`，合并版会让旧入口继续工作以避免重复注册。切换时只启用合并版即可，保留数据目录。

已有的 `review-1`、`suite-1`、`run-1` 文件可直接使用。加载旧报告时只在内存转换，原文件保持不变。默认路径为 `$DSH_HOME/regression`，未设 `DSH_HOME` 时使用 `~/.dsh/regression`。可用 `DSH_REGRESSION_HOME` 指定旧目录，插件的 `stateDir` 优先级最高。旧会话仍按会话 ID 摘要存于 `sessions/<摘要>`，个人库位于 `library/`。两者使用 `suites/` 和 `runs/` 子目录。

命令行二进制 `dsh-regression` 与 `dsh --profile eval regression` 使用同一组参数。开发时也可在包目录运行 `node regression/cli.js` 加相同参数。

```text
scan <会话.jsonl> <复核.json>
approve <复核.json> <测试集.json> <用例ID> ...
merge <新测试集.json> <测试集1.json> <测试集2.json> ...
fixture <测试集.json> <模拟响应.json> <报告.json> [次数]
run <测试集.json> <模型名> <报告.json> [次数] --live
report <报告.json>
compare <基准.json> <候选.json> [--gate]
```

命令行实测需要显式 `--live`，从环境变量 `REGRESSION_API_URL` 读取完整的 Chat Completions 地址，可选 `REGRESSION_API_KEY`。仅支持 HTTPS 或本机 HTTP。聊天实测复用 DSH 的模型服务。每例每次最多四步，每次执行最多 100 个样本。虚拟工具只操作内存文件，终端请求一律拒绝。

自动提取只覆盖明确的可检查规则，例如禁止写文件、禁止调用工具、精确回复和纯 JSON。脱敏属于尽力处理，复核时仍需检查隐私。报告可能包含任务和回答摘要，对外分享前请检查内容。虚拟评测不生成真实工作区轨迹，缺少的成本和工具指标会留空。不同测试集、模式或重复次数的报告不能配对。

## 侧栏评测工作台

打开会话，点击「新会话」旁的「评测」。侧栏收起时点击蓝色波形图标。没有个人档案时默认进入「纠正记录」。

1. **纠正记录**　点击「扫描本次会话」，核对任务和规则后勾选保存。选择「历史会话」时须先选择目录再扫描，也可以打开已有历史库，编辑任务与检查规则，逐条通过或拒绝。发布时仅收录该库已通过的用例。
2. **测试集**　选择已保存的测试集，检查任务与虚拟文件。可以合并去重、导出 Benchmark，或选择每例次数和模型。按基准复测时自动核对测试集并沿用原次数。确认实测前会显示最大请求数。此处的会话实测独立于个人档案的 A/B 日额度。
3. **评测报告**　选择报告查看成绩，指定基准后可比较变化、导出 HTML，也可查看本机存储位置或体验离线示例。

工作台自动为新文件命名，保存到本机个人库，可跨会话复用。已有命令仍可用于自定义名称。在「实验与分析」中可以直接选择文件与参数。

### 实验与分析

- **A/B 实验**　选择已导出的 Benchmark、基线和候选配置。可直接使用内置配置，或选本机可信补丁。设置档案、轮次、每日额度和诊断选项，点「预览执行计划」。预览不调用模型，确认后才执行并登记。确认仅限当前会话，五分钟后过期。再次登记会更新目标档案的复测配置。持续检测由 DSH 宿主运行，「检查到期任务」按当前策略手动检查一次。
- **导入历史**　选择本地完整实验目录，或选带有 createdAt 的 comparison.json（不超过 1 MB，会发送给当前 DSH 主机）。只导入单个文件时不包含 HTML 看板或原始轨迹。旧格式请使用完整实验目录。只读导入不会启用复测。
- **CI 门禁**　选择基准、候选报告，可指定质量、成本、延迟、幻觉率、分组退化阈值与显著性要求。指标门禁输出 JSON，逐例回归门禁可检查两份行为报告。面板显示本次判定，不会修改远程 CI 流水线。
- **数据工具**　下拉选择校验、实测、来源核验、复现、裁判重判、报告、比较、分标签分析、排行榜、CSV、HTML、导入 Codex 或 Claude Code 日志、模拟测试或已配置的 API 实测。重判仍需原始轨迹和可用的裁判模型。独立 API 依赖宿主事先配置的 REGRESSION_API_URL 与相应凭据。普通测试集可直接使用 DSH 当前模型。

面板在当前 DSH 主机的回归数据目录下创建 studio 子目录。「本地文件放在哪里？」显示具体位置。评测库和当前会话中的测试集、Benchmark、报告会自动列出。其余文件用文件管理器放入下列目录后，点击面板右上角刷新。

| 子目录 | 用途 |
| --- | --- |
| patches | 仅放自行核验过的可信 Cordis 补丁。运行补丁可改变插件行为。 |
| benchmarks | 本地 JSON 或 YAML 评测文档及配套资源 |
| runs | 原生或行为报告，以及新生成的实测、导入、重判和复现结果 |
| archives | 每个子目录放一份完整的历史实验 |
| logs、fixtures | 外部 JSONL 会话、模拟响应 JSON |
| exports、experiments | 导出文件、预览计划与正式 A/B 实验 |

Web 端不提供任意启动命令、外部路径授权、脚本检查或任意补丁上传。标准实测使用 headless 配置，启动器优先使用宿主配置的 studioLauncher 参数数组，随后查找 DSH 的 CLI 入口，最后使用 PATH 中的 dsh。自定义可执行程序、外部路径授权和独立进程常驻检测仍可使用 CLI。

## V1.0 · 个人能力档案

在已装同一个 DSH Eval 包的 eval 与 Web 配置中共用本机的 `DSH_REGRESSION_HOME`，默认是 `$DSH_HOME/regression`。打开 DSH Web 会话，点击左侧「新会话」旁的「评测」。侧栏收起时，点击加号下方的蓝色波形图标。打开面板只读取档案，不会触发复测。没有侧栏入口时，可用 `/regression` 菜单中的「个人能力档案」。首次使用可以先只读导入已有的 V0.5 完整实验目录。导入不会执行补丁，也不会开放复测权限。

```powershell
dsh --profile eval regression profile import main experiment
dsh --profile eval regression profile show main
```

要启用复测，使用已审核的行为 Benchmark、可信的两份补丁以及新输出目录登记一次。可在测试用例的 tags 中加 `ability:指令遵循` 等能力标签，允许多标签。未标注时按检查规则归类，旧版报告按用例 ID 显示。多标签用例只在总分计一次。首次执行前可另用 `--plan --out preview01` 看最大执行量，预览不登记。

```powershell
dsh --profile eval ab reviewed.json --a base.yml --b candidate.yml --trials 2 --seed 42 --affected --diagnose --out run01 --track main --daily 80
```

- **诊断结果** 展示所选报告的分项成绩和 V0.5 单因素证据。展开「配置变化与原始证据」获取 HTML 路径。原始目录保留轨迹和工作区，请勿公开。移动目录或改写 comparison.json 后，历史摘要仍然保留，详情会标记不可核验。
- **历史趋势** 按基准测试集摘要、基线补丁摘要、种子、轮次和选例分组。点选柱子或历史时间查看当次证据。范围和变化按候选有效试验通过率计算，变化单位是百分点。主对照有执行错误的记录只进列表。候选可以变化，基线模型服务或外部环境仍可能漂移，请一并检查实际配置快照。
- **一键复测** 使用本机最近一次登记的输入路径、启动器和评测参数，重新执行 A/B 及已开启的诊断。不会执行导入报告内的命令。请确保 Web 服务进程也能启动该 DSH，并具有正确的模型访问环境。修改基线、Benchmark 或手动模式下的候选补丁后，应在本机重新审核并用同名 `--track` 和新输出目录登记。
- **持续检测** 默认仅手动。开启后由加载此插件的聊天宿主或前台 `profile watch` 每 30 秒检查一次。两者都关闭时不运行。定时模式按上次完成时间计算，变更模式在冷却结束后检查候选补丁文件内容摘要，监控范围不包括补丁引用的外部文件。暂停阻止下一次自动检测，手动复测仍可用。变更模式允许自动执行更新过的候选补丁，请仅监控由你控制的可信路径。
- **用量** 按档案和 UTC 日期统计，初始默认 100 次，范围 1 至 1000000。首次登记、自动检测、手动复测共用上限。开始前按最大执行次数预留，完成后按主对照、基线复测及单因素复测实际轮数结算，执行错误也消耗次数。异常中断保留预扣。一轮可能包含多次模型请求，不能据此限制 token 或实际费用。
- 档案在 `profiles/`，复测输出在 `runs/<档案名>/`。档案保存启动参数和本机路径，启动命令中请勿写入密钥。所有能访问同一 DSH 数据目录的会话共用档案与复测权限。请将 Web 访问限制在可信用户范围内。

以下操作也可从命令行执行。第二个数字是每日执行上限。间隔单位为分钟，取值 1 至 43200。单次 `tick` 只在触发条件满足时执行，适合接入现有计划任务。使用 Ctrl+C 结束前台检测。

```powershell
dsh --profile eval regression profile set main change 15 80
dsh --profile eval regression profile set main interval 1440 80
dsh --profile eval regression profile pause main
dsh --profile eval regression profile resume main
dsh --profile eval regression profile tick main
dsh --profile eval regression profile watch
dsh --profile eval regression profile rerun main
dsh --profile eval regression profile set main manual 60 80
```
