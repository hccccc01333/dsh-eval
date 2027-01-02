<p align="center"><img src=".github/readme/hero.svg" alt="dsh-eval: Compare runs, case by case" width="100%"></p>

# dsh-eval

Run the same benchmark cases against two DeepSeek Harness profiles. See which cases improved or regressed, and open the recorded traces to inspect what happened.

**TL;DR:** Compare two DeepSeek Harness profiles case by case — one `benchmark.yaml` in; reproducible traces, paired statistics, CI gates, and a standalone HTML dashboard out.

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

**[Install and run an example](#quick-start)** · [See more output examples](#what-it-looks-like) · [中文](README.zh.md)

<img src="assets/dashboard.png" alt="Example dashboard with a paired comparison, confirmed case changes and calibration" width="820">

One `benchmark.yaml` in; JSON results and a Markdown report out. The dashboard above is an example of the output, not a claim that one model always wins.

**Contents:** [Agent evaluation center](#agent-evaluation-center) · [Quick start](#quick-start) · [Highlights](#highlights) · [Why dsh-eval?](#why-dsh-eval-instead-of-an-ad-hoc-script) · [What it looks like](#what-it-looks-like) · [Benchmark document](#benchmark-document) · [Metrics](#metrics) · [CLI](#cli) · [Contributing & Feedback](#contributing--feedback) · [Star History](#star-history) · [License](#license)

---

## Agent evaluation center

Open an active DSH session with the plugin enabled and choose **评测 → Agent 评测**. Compare one to four configurations using the six built-in tasks or a local behavior benchmark. Review the inputs, acceptance checks and execution count before confirming. Choose **查看示例报告** to explore a sample without calling a model.

![Agent evaluation setup with sample configurations](assets/agent-center.png)

Inspect replies, tool calls and file changes for each trial. The panel reports execution errors separately and calculates pass rates over valid trials. The evaluation lab also supports browser and code checks, blind review, session replay and configuration comparisons. Passive evaluation is opt-in. Live runs can incur charges. Only run trusted tasks and patches, and keep raw traces and workspaces private.

**Evaluation workbench.** Click **评测** beside New Session. Review corrections under **纠正记录**, export a Benchmark or confirm a model run under **测试集**, and compare reports or export HTML under **评测报告**.

**Experiments and analysis.** The sidebar includes **A/B 实验** for registration and historical imports, **CI 门禁** for local gate results, and **数据工具** for native runs, verification, rejudging, replay, import and export.

**V1.0 personal profiles.** Append `--track main --daily 80` to a trusted A/B run. In an active DSH Web session, click **评测** beside New Session (the blue pulse icon when collapsed) to inspect diagnoses, browse comparable trends, rerun the registered experiment or enable periodic or candidate-patch checks. The daily limit counts headless trials. Automation starts off.

## Behavior regression

Run `/regression history @work project-a` on a selected DSH sessions subdirectory. Use `review` to inspect, edit, approve or reject individual cases, `publish` to save a local suite and `benchmark` to export a validated Eval document. No model request is needed for these steps.

Regression ships in dsh-eval. Run `node packages/eval/regression/cli.js demo` offline from this checkout. A Web or Desktop profile with this bundle exposes `/regression`. The eval profile exposes `dsh --profile eval regression`. The same package also provides the `dsh-regression` executable.

Try `/regression demo preview` for an offline HTML example. Use `scan` to review corrections and `approve` to select cases. Prefix a name with `@` to share that record across sessions using the same data directory. Chat runs, retests and profile checks can call a model. After `/regression run @daily @base 2`, use `/regression retest @daily @base @next` to check the suite and repeat the baseline trial count. Export the comparison with `/regression dashboard @base @next review`. [Walkthrough, compatibility and gate policies](packages/eval/regression/README.md).

Use `ab --affected --diagnose --plan` to preview selection and execution counts offline. Omit `--plan` to run the comparison and isolated reruns. In DSH Web pick the demo from `/regression` to see an in-session comparison.

V0.4 records per-trial model routes, plugin versions and activation, Skill fingerprints and project instructions. Open `index.html` to filter trials and inspect changes or read `configuration.json`. DSH Web clients with extension support expose offline actions in the `/regression` menu.

Run `dsh --profile eval ab reviewed.json --a base.yml --b candidate.yml --out experiment` with two trusted headless patches. Live runs can incur model costs. Keep the output private as it includes raw patches and session traces.

## Quick start

Install the package directly:

```sh
pnpm add dsh-eval
dsh plugin --profile eval add dsh-eval
```

The workspace uses DSH `0.4.0-rc.2` and Cordis `4.3.0`. DSH `0.3.0-rc.5` remains supported. CLI validation and offline replay also passed on `0.4.1-alpha.2`. Desktop uses its bundled launcher.

```sh
git clone https://github.com/hccccc01333/dsh-eval.git
cd dsh-eval
pnpm install
pnpm --filter dsh-eval build
pnpm --filter dsh-eval test
```

Running benchmarks needs a `dsh` launcher; `pnpm test` does not (the suite is keyless, with a fake `dsh` and recorded session-log fixtures):

```sh
dsh plugin --profile eval add dsh-eval
cp examples/minimal-benchmark.yaml benchmark.yaml  # self-contained, no fixtures needed
dsh eval validate benchmark.yaml
dsh eval run benchmark.yaml --out run-v1.json
dsh eval report run-v1.json --brief
dsh eval run benchmark.yaml --out run-v2.json
dsh eval compare run-v1.json run-v2.json
dsh eval import codex ~/.codex/sessions/.../session.jsonl --out codex-run.json
```

## Highlights

- 🏃 `dsh eval run benchmark.yaml` — orchestrate one headless `dsh` subprocess per case × trial
- 🧵 Trace harvesting from persisted session logs (everything a model sees is reconstructable from the log)
- 📊 Automatic metrics: task success, tool success, tool-selection accuracy, steps, tokens, latency, cost, retry, invalid tool calls, context usage
- ✅ Scripted grading: tool constraints (`tool`/`tools`/`toolAnyOf`/`toolRegex`/`toolNot`), check commands (`check`/`checkArgv`/`checkShell`), and `answerRegex` final-answer checks without an LLM judge
- ⚖️ LLM judge: final-answer score and hallucination flags, with optional gold answers and visible judge failures
- 🧬 Subagent trace merging: child session logs fold into the trial metrics
- 🆚 Paired A/B: same-case win/lose/tie statistics across two runs
- 📐 Paired inference: exact sign test with power/MDE floor, seeded bootstrap intervals on every mean delta, Bonferroni-corrected across the printed family, plus per-case significance to locate confirmed regressions
- 🛡️ Reliability: per-case pass@1 / pass@k / pass^k, flaky-case detection, hardest-case ranking, and a strict rate that keeps timed-out/error trials in the denominator
- 🎯 Precision: seeded bootstrap intervals for single-run rates (including strict pass@1 over all trials) plus latency p50/p95, so small runs show their uncertainty
- 🤝 Agreement: judge/script concordance and Cohen's kappa, so a proxy judge can be checked against real checks
- ⚡ Parallel trials: `concurrency` / `--concurrency` runs several case × trial executions at once, results still ordered
- 🔁 Keyless replay: record once with a key, replay in CI from recorded logs
- 🔌 Cross-harness import: `dsh eval import codex|claude-code <log> --out run.json`
- 📝 `dsh eval report run.json` — Markdown report with per-trial scores, pooled rates, reliability and precision blocks; `--brief` prints a compact terminal summary, `--json` emits all derived blocks as structured data
- 📤 `dsh eval export run.json [--out trials.csv]` — flat trial-level CSV for spreadsheets and notebooks, with formula injection and quoting safely escaped
- 🖥️ `dsh eval dashboard a.json [b.json ...] --out report.html` — standalone dark-mode-aware HTML dashboard: one run, two-run comparison (paired inference and confirmed case changes), or a leaderboard for three or more (`--metric strictPassAt1` supported, including the paired verdict against the leader), no external assets
- 🔎 `dsh eval validate benchmark.yaml [--json]` — preflight a benchmark and warn about weak evidence before spending tokens
- 🔏 `dsh eval provenance run.json benchmark.yaml [--json]` — verify the stored benchmark digest against the current YAML, prompts, workspaces and replay inputs; a mismatch or missing digest exits 1
- 🏆 `dsh eval leaderboard a.json b.json c.json` — rank any number of runs by task success with gap-to-leader and a Bonferroni-corrected paired verdict against the leader; `--metric strictPassAt1` ranks by the error-inclusive rate instead, and `--json` supports automation
- 🚦 `dsh eval gate candidate.json --baseline base.json --max-drop 0.05 [--max-segment-drop 0.02] [--require-significance] [--json]` — CI quality and resource-budget gate; significance mode only fails on statistically confirmed regressions, and `--max-segment-drop` catches a regression concentrated in one case tag even when the pooled rate is flat
- 📈 `dsh eval compare v1.json v2.json` — signed `B - A` table plus paired inference; `--json` for structured output
- ♻️ `dsh eval rejudge run.json --out rejudged.json` — re-judge stored traces with a new judge model or rubric, without re-running the agent; a recorded SHA-256 trace digest rejects tampered logs
- 🧪 `dsh eval reproduce run.json benchmark.yaml --out replay.json` — replay a recorded run with its seed and overrides, refuse a changed benchmark digest, and print before/after completion and success rates; `--json` emits the comparison for automation
- 🧩 `dsh eval segments base.json candidate.json` — per-tag deltas for task success and judge score across two runs; `--json` and `--out` supported

## Why dsh-eval instead of an ad-hoc script

| Concern | Ad-hoc loop | dsh-eval |
|---|---|---|
| A model times out | Dropped from the average | Counted in strict pass@1 |
| "Model B is better" | One pooled number | Paired sign test, power floor, bootstrap intervals |
| Many cases compared | P-hacking by cherry-picking | Bonferroni-corrected per-case evidence |
| Different config, same report | Easy to mislabel | Digest folds YAML, prompts, workspaces and CLI overrides |
| CI regression check | Brittle threshold | Hard budgets + optional significance gate |
| Judge quality | Assumed reliable | Agreement, kappa, separation, ranking accuracy, Brier |
| Share results | Screenshots of a terminal | Self-contained HTML, JSON, CSV |

## What it looks like

### Standalone HTML dashboard

![Standalone dashboard with summary cards, paired comparison, confirmed case changes and calibration](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/dashboard.png)

`dsh eval dashboard a.json b.json --out report.html` produces one self-contained file: no CDN, no runtime fetch, no external CSS. The two-run view pairs trials by `caseId`, shows bootstrap intervals, and highlights only the case changes that survive Bonferroni correction.

### Multi-run leaderboard

![Leaderboard ranked by strict pass@1 with paired verdicts against the leader](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/leaderboard.png)

With three or more runs, the same dashboard becomes a leaderboard. `--metric strictPassAt1` ranks by the error-inclusive rate so a model that times out on hard cases cannot win on a survivor-only average; the last column reports the family-corrected paired verdict against the leader.

### CI gate and terminal output

![CLI progress lines and a passing CI gate with confirmed case regressions](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/cli.png)

Progress lines are bounded and control-character safe, every command refuses an `--out` path that names one of its inputs, and `dsh eval gate` turns a comparison into a PASS/FAIL build step with hard resource budgets. In significance mode a confirmed case regression also fails the gate, so a green build never advertises a known regression.

## Status

`dsh-eval@0.6.1` · 567 tests · 100% statement/branch/function/line coverage on `src` · typecheck clean · CI on Linux and Windows.

Installable since `0.3.1`: the `0.3.0` tarball omitted the runtime modules its entry imports, so every install failed with `ERR_MODULE_NOT_FOUND`. See [CHANGELOG.md](CHANGELOG.md).

## Benchmark document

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

This example is self-contained: `answerRegex` grades the final answer without a
workspace or check script. The copyable file is
[examples/minimal-benchmark.yaml](examples/minimal-benchmark.yaml). Each trial
runs in a private temp workspace with an isolated `DSH_HOME` and non-interactive
permissions; the primary session log becomes the trial's trace. For scripted
grading (`checkArgv`/`checkShell`, tool matching), `workspace`, `trials`, `seed`
and other fields, see [packages/eval/README.md](packages/eval/README.md).

## Metrics

| Metric | Source |
|---|---|
| Task success | `expected.check` exit 0 |
| Tool success / rate | tool results in the session log |
| Tool-selection accuracy | `expected.tool` substring match |
| Steps / turns | session log turns and tool events |
| Tokens / context usage | disjoint token buckets + billed context |
| Latency | `llmMs` / `toolMs` / `ttftMs` / `latencyMs` |
| Cost | per-model pricing table (`pricing`) |
| Retry | `llm/retry` events |
| Invalid tool call | tool results carrying an internal failure identity |
| Final answer score / hallucination | LLM judge verdict from `judge` config |

Benchmarks are fingerprinted with SHA-256 over the YAML source plus every
resolved input — prompt files, workspace trees and replay logs. The digest is
stored in each run and shown by `report`, `validate` and the HTML dashboard, so
fixture edits cannot silently change what a result means. CLI option overrides
are recorded separately in the run's option fields.

## CLI

| Command | What it does |
|---|---|
| `dsh eval run benchmark.yaml --out run.json [--trials N] [--concurrency N] [--seed N]` | Execute the benchmark, stream progress to stderr, write the JSON run; overrides are folded into provenance |
| `dsh eval report run.json` | Render a run as Markdown |
| `dsh eval report run.json --brief` | Print a compact terminal summary without the per-trial table |
| `dsh eval report run.json --json` | Emit the run and all derived blocks as JSON |
| `dsh eval report run.json [--out report.md]` | Write any report variant to a file instead of stdout |
| `dsh eval export run.json [--out trials.csv]` | Flatten trials into a safely escaped CSV |
| `dsh eval dashboard a.json [b.json ...] --out report.html [--metric strictPassAt1]` | Write a standalone HTML dashboard or multi-run leaderboard (`--metric` affects 3+ runs only) |
| `dsh eval validate benchmark.yaml [--json] [--out file]` | Preflight a benchmark with evidence warnings |
| `dsh eval provenance run.json benchmark.yaml [--json] [--out file]` | Verify the run's benchmark SHA-256 against the current inputs; mismatches exit 1 |
| `dsh eval leaderboard a.json b.json ... [--metric taskSuccess\|strictPassAt1] [--json] [--out file]` | Rank runs by pooled or error-inclusive success |
| `dsh eval gate candidate.json --baseline base.json [--max-drop 0.05] [--max-segment-drop 0.02] [--json] [--out file]` | Fail CI on regressions; `--max-drop` is the tolerated fractional drop (default `0` = any drop fails), `--max-segment-drop` also gates each shared case tag, `--json` emits a machine-readable verdict |
| `dsh eval compare base.json candidate.json [--json] [--out file]` | Compare two runs with deltas and paired inference |
| `dsh eval rejudge run.json --out rejudged.json` | Re-judge stored traces offline and write a new report |
| `dsh eval reproduce run.json benchmark.yaml [--out replay.json] [--json]` | Replay with the baseline's recorded settings; a changed benchmark digest is rejected |
| `dsh eval segments base.json candidate.json [--json] [--out file]` | Compare two runs by case tag with signed deltas |
| `dsh eval import codex\|claude-code log.jsonl --out run.json` | Import an external session log as a one-trial run |

Every read-only renderer (`report`, `compare`, `validate`, `leaderboard`, `gate`,
`export`) accepts `--out <file>` and creates parent directories; without it the
output goes to stdout.

## Roadmap

- Per-arm leaderboards over paired trials
- Web UI dashboard for run reports and comparisons

Both are open ideas; completed work is in [CHANGELOG.md](CHANGELOG.md) and the
prioritized gap list is in [ROADMAP.md](ROADMAP.md).

## Repository layout

```
packages/eval/    plugin bundle + CLI app + tests
scripts/          harness-closure.mjs — optional local-harness workspace closure
```

`dsh eval run` also takes `--trials`, `--concurrency`, `--dsh`, `--profile`, `--quiet` and `--allow-external-paths`; `dsh eval validate` accepts `--allow-external-paths` too, and `dsh eval import` takes `--case-id`. Third-party benchmarks are path-contained unless the trusted operator passes `--allow-external-paths`. Replay uses the installed launcher and the local `@deepseek-ai/dsh-llm-replay` peer. Use trusted recordings only, as tools can still run.

## Releasing

Bump `version` in `packages/eval/package.json` and add a CHANGELOG section, then push a matching tag:

```sh
git tag v0.6.1 && git push origin v0.6.1
```

`.github/workflows/release.yml` re-runs the gates and publishes to npm through **trusted publishing (OIDC)** with a provenance statement — no token on any machine. The npm Trusted Publisher entry (GitHub Actions, workflow `release.yml`) is already configured; every release from `0.5.0` onward has shipped this way. The account's second factor is a security key, so a long-lived token is neither stored nor needed.

See [RELEASE.md](RELEASE.md) for the full release checklist, the exact Trusted
Publisher fields (needed again only if the publishing account or repository
changes), and the manual OIDC identity check.

## Contributing & Feedback

Issues and pull requests are welcome — bug reports, benchmark ideas, documentation fixes, and focused code changes alike.

- **Bugs / feature requests:** open an [issue](https://github.com/hccccc01333/dsh-eval/issues) with the `dsh-eval` version (`dsh-eval@0.6.1`), Node version, `dsh --version`, and the command or YAML that triggered it.
- **Pull requests:** open a PR against [`master`](https://github.com/hccccc01333/dsh-eval/commits/master). Run the same gates as CI before pushing:

  ```sh
  pnpm install --frozen-lockfile
  pnpm --filter dsh-eval run typecheck
  pnpm --filter dsh-eval run test:coverage
  pnpm --filter dsh-eval run build
  pnpm --filter dsh-eval run test:pack
  ```

  The coverage thresholds in `packages/eval/vitest.config.ts` require 100%, and `test:pack` imports the packed tarball through its real `exports` map.
- **Feedback:** if dsh-eval helps your evaluation workflow, [give it a star](https://github.com/hccccc01333/dsh-eval?tab=stargazers) — it helps other DeepSeek Harness users find the project.

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=hccccc01333/dsh-eval&type=Date)](https://star-history.com/#hccccc01333/dsh-eval&Date)

## License

MIT

<sub>[Project icon · SVG](.github/readme/icon.svg)</sub>
