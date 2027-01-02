# `dsh-eval`

English | [中文](README.zh.md)

The workspace uses DSH `0.4.0-rc.2` and Cordis `4.3.0`. DSH `0.3.0-rc.5` remains supported. CLI validation and offline replay also passed on `0.4.1-alpha.2`. Desktop uses its bundled launcher.

[![npm version](https://img.shields.io/npm/v/dsh-eval)](https://www.npmjs.com/package/dsh-eval)
[![CI](https://github.com/hccccc01333/dsh-eval/actions/workflows/ci.yml/badge.svg)](https://github.com/hccccc01333/dsh-eval/actions/workflows/ci.yml)
[![license](https://img.shields.io/github/license/hccccc01333/dsh-eval)](LICENSE)

![dsh-eval — evidence-grade agent evaluation](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/hero.png)

**Evidence-grade agent evaluation for [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness).** One `benchmark.yaml` in; auditable JSON, Markdown, CSV and self-contained HTML out.

| | |
|---|---|
| **Honest rates** | Strict pass@1 keeps timeouts and errors in the denominator |
| **Real inference** | Paired sign tests, power floors, bootstrap intervals, Bonferroni correction |
| **Auditable runs** | YAML + prompts + workspaces + overrides folded into one digest |
| **Judge QA** | Agreement, kappa, separation, ranking accuracy and Brier score |
| **CI-ready** | `--require-significance` gate with hard cost/latency budgets |
| **Zero-asset reports** | Standalone dark-mode HTML dashboards with no external dependencies |

Use `ab --affected --diagnose --plan` to preview selection and execution counts offline. Omit `--plan` to run the comparison and isolated reruns. In DSH Web pick the demo from `/regression` to see an in-session comparison.

V0.4 records per-trial model routes, plugin versions and activation, Skill fingerprints and project instructions. Open `index.html` to filter trials and inspect changes or read `configuration.json`. DSH Web clients with extension support expose offline actions in the `/regression` menu.

Run `dsh --profile eval ab reviewed.json --a base.yml --b candidate.yml --out experiment` with two trusted headless patches. Live runs can incur model costs. Keep the output private as it includes raw patches and session traces.

## Agent evaluation center

Open an active DSH session with the plugin enabled and choose **评测 → Agent 评测**. Compare one to four configurations using the six built-in tasks or a local behavior benchmark. Review the inputs, acceptance checks and execution count before confirming. Choose **查看示例报告** to explore a sample without calling a model.

![Agent evaluation setup with sample configurations](https://raw.githubusercontent.com/hccccc01333/dsh-eval/v0.6.1/assets/agent-center.png)

Inspect replies, tool calls and file changes for each trial. The panel reports execution errors separately and calculates pass rates over valid trials. The evaluation lab also supports browser and code checks, blind review, session replay and configuration comparisons. Passive evaluation is opt-in. Live runs can incur charges. Only run trusted tasks and patches, and keep raw traces and workspaces private.

**Behavior regression in 0.6.0.** Use `/regression demo preview` for an offline HTML example. In chat, `retest` validates the suite against a saved baseline and repeats its trial count. Use `dashboard` to compare saved results without another model request. The CLI also offers `dsh --profile eval regression demo` and `dsh-regression demo`. [Usage, data storage and migration](regression/README.md).

Install the bundle in the profile you use. To run benchmarks, use the eval profile.

```sh
dsh plugin --profile eval add dsh-eval
dsh eval run benchmark.yaml --out run-v1.json
dsh eval report run-v1.json --brief
dsh eval run benchmark.yaml --out run-v2.json
dsh eval compare run-v1.json run-v2.json
dsh eval provenance run-v1.json benchmark.yaml
```

`dsh eval provenance <run.json> <benchmark.yaml>` re-hashes the benchmark YAML, its prompt files, workspace trees and replay logs and compares the result with the run's `benchmarkSha256`. It prints `match`, `missing` or `mismatch`, supports `--json`, and exits 1 unless the digests match, so CI can reject reports whose inputs changed after the run. A mismatch also prints the current benchmark source hash and the run's recorded overrides, so the operator can tell which side changed. Effective CLI overrides (`--trials`, `--concurrency`, `--profile`, `--dsh`) are persisted as `benchmarkOverrides` and folded into that digest, so a run with altered settings cannot verify against the unchanged YAML.

`dsh eval` is a launcher alias for `--profile eval`; the eval profile composes `dsh-base` plus this bundle. Each trial spawns the benchmark-configured `dsh` command (default `dsh`) against the benchmark-configured profile (default `headless`) with a private temp workspace, an isolated `DSH_HOME`, and a patch overlay forcing plain-JSONL persistence and non-interactive workspace-write/never-approval permissions. The harvested primary session log becomes the trial's trace, and subagent child logs under the trial's `DSH_HOME` are merged into it before the metric fold.

Trials are independent — private temp workspace, isolated `DSH_HOME`, own patch overlay — so `concurrency` runs that many of them at once. The run record still lists results in case-then-trial order whatever the interleaving, and `--concurrency` overrides the document. Raising it trades wall time for peak CPU, memory, and concurrent model quota.

Reports flag anomalous trials (latency, tokens, steps or retries outside the
run's 1.5×IQR fence) and surface check commands that could not be started as
configuration errors rather than model failures — a path typo no longer looks
like a 0% model score. Comparison dashboards draw paired confidence intervals
as inline forest plots, and multi-run leaderboards mark configurations that are
dominated on the cost–quality frontier (or impossible to replace cheaply).
Cases may declare `tags: [hard, ts]`; reports then break results down by
dimension and group failures by cause.

While a run is in flight, each finished trial writes one bounded line to stderr, e.g. `[eval] 3/12 golden #1 task pass, 1204 ms`. Errors print their sanitized message, and agent-controlled case ids cannot inject newlines. Pass `--quiet` for scripts that want only the final stdout summary.

**Evaluation workbench.** Click **评测** beside New Session. Review corrections under **纠正记录**, export a Benchmark or confirm a model run under **测试集**, and compare reports or export HTML under **评测报告**.

**Experiments and analysis.** The sidebar includes **A/B 实验** for registration and historical imports, **CI 门禁** for local gate results, and **数据工具** for native runs, verification, rejudging, replay, import and export.

**V1.0 personal profiles.** Append `--track main --daily 80` to a trusted A/B run. In an active DSH Web session, click **评测** beside New Session (the blue pulse icon when collapsed) to inspect diagnoses, browse comparable trends, rerun the registered experiment or enable periodic or candidate-patch checks. The daily limit counts headless trials. Automation starts off.

## See it in action

![Standalone dashboard](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/dashboard.png)

*Two-run dashboard: paired comparison, confirmed case changes and judge calibration in one self-contained file.*

![Leaderboard](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/leaderboard.png)

*Three-plus-run leaderboard with strict pass@1 ranking and paired verdicts against the leader.*

![CLI gate](https://raw.githubusercontent.com/hccccc01333/dsh-eval/master/assets/cli.png)

*Bounded progress lines and a CI gate that fails on confirmed per-case regressions.*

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

This self-contained example grades the final answer with `answerRegex`, so no
workspace or check script is needed. Scripted grading (`checkArgv`/`checkShell`,
tool matching) and the other fields are below.

| Field | Default | Meaning |
|---|---|---|
| `name` | required | Benchmark name, also the run record's `benchmark` field. |
| `model` | required | Model id for pricing lookup and run reporting. |
| `profile` | `headless` | dsh profile each trial spawns. |
| `command` | `[dsh]` | dsh launcher argv. |
| `trials` | `1` | Trials per case. |
| `concurrency` | `1` | Case x trial executions allowed in flight at once; `1` keeps the run strictly serial. |
| `timeoutMs` | `600000` | Per-trial timeout; the direct child is killed on expiry. |
| `seed` | `0` | Base seed: trial n receives `DSH_EVAL_SEED=seed+n-1` in its environment, and the value also seeds report bootstraps. A harness must read that variable for deterministic sampling. |
| `allowExternalPaths` | `false` | Ignored inside the YAML itself. The trusted operator enables external `promptFile`, `workspace` and `replay.dir` paths with `dsh --profile eval run <file> --allow-external-paths` (also accepted by `validate`); third-party documents are contained by default. |
| `cases[].id` | required | Stable case id. |
| `cases[].prompt` / `cases[].promptFile` | exactly one | Task text, inline or relative to the benchmark file. |
| `cases[].workspace` | absent | Workspace tree copied into each trial, relative or absolute. |
| `cases[].timeoutMs` | absent | Positive per-case timeout overriding the benchmark `timeoutMs` for both the agent child and scripted checks. |
| `cases[].expected` | absent | Scripted grading: `tool` (legacy substring), `tools` (all listed substrings), `toolAnyOf` (at least one), `toolRegex` (validated at load) and `toolNot` (none) all combine against recorded tool-call names; `checkArgv` (preferred), `check` (legacy string, quotes supported), or `checkShell` (explicit opt-in, pipes/redirection) runs in the trial workspace after the agent exits (exit 0 = task success); `answer` is a gold answer passed to the judge, while `answerRegex` (validated at load) matches the full final assistant answer and sets `taskSuccess` when no check command is configured, giving deterministic grading without a judge. The regex runs in a time-boxed worker, so a catastrophic benchmark regex cannot hang the evaluator, and a case combining a check command with `answerRegex` is flagged by `validate` because the regex is ignored. At least one field is required, and at most one check mode. Check processes are detached and killed as a group at the trial timeout. |
| `pricing` | absent | Per-million-token USD prices keyed by model id; absent models report `costUsd: null`. |

### Judge

`judge` enables LLM-judge scoring of final answers and hallucination:

```yaml
judge:
  provider: deepseek
  model: deepseek-v4
  rubric: Prefer correct, concise fixes.
  maxScore: 10
```

| Field | Default | Meaning |
|---|---|---|
| `provider` | `deepseek` | LLM provider route for the judge call. |
| `model` | benchmark `model` | Judge model id. |
| `rubric` | absent | Task rubric appended to the judging prompt. |
| `maxScore` | `10` | Maximum final-answer score. |

When a case sets `expected.answer`, the judge receives it as the reference answer and is instructed to score factual agreement with it rather than fluency. If a judge call fails or returns an unusable reply, the verdict carries `judgeError` and the run's `grading.judgeFailures` counts it; the report prints the count instead of silently dropping the score from the mean.

The judge builds a strict-JSON prompt from the case and the merged trace. A
trial carries its verdict (`finalAnswerScore`, `hallucination`, `rationale`)
when the reply parses; unusable output or a chat failure reads as null verdict
fields, never as a failed trial. A run with a configured judge fails before
starting when the host exposes no LLM chat seam.

## Metrics

The metric fold computes the automatic metrics directly from the session log: `turns`, `steps`, `toolCalls`, `toolResults`, `toolSuccess` plus `toolSuccessRate`, `invalidToolCalls` (results carrying an internal failure identity), `retries` (`llm/retry`), disjoint token buckets and totals, billed context tokens, `llmMs`/`toolMs`/`ttftMs`/`latencyMs`, and `costUsd` when pricing is configured. Scripted grading adds per-trial `taskSuccess` (check-command exit 0, or an `answerRegex` match on the final answer when no check command is configured) and `toolSelectionAccuracy` (all configured tool constraints hold) and pools them into run-level rates. `checkArgv` avoids shell interpretation entirely; `checkShell` is for trusted benchmark files that need pipes or redirection. A hung check is terminated with its whole process group at the trial timeout, so one bad verifier cannot stall a run.

Child session logs under the trial's DSH_HOME are merged into the trial trace
before the fold, so delegated subagent work counts toward steps, tokens, tool
calls, retries, and latency. LLM-judge verdicts add per-trial
`finalAnswerScore` and `hallucination` and pool into run-level mean score and
hallucination rate.

## Run report

`dsh eval run benchmark.yaml --out run.json` writes one JSON document per run: benchmark and model identity, per-trial outcomes with absolute trace paths, aggregate metrics (means for counts and wall times, pooled success rate), and pooled grading rates. `dsh eval report run.json` renders the run as markdown. Trial workspaces and traces stay under the run's `tempRoot` (a private temp directory) and are not deleted; remove them when the run is no longer needed. `--seed N`, `--trials N`, `--concurrency N`, `--profile name` and `--dsh "cmd"` override the YAML for one run; every override is recorded in `benchmarkOverrides` and folded into `benchmarkSha256` so `provenance` cannot report a match against a differently configured run.

The markdown report appends a **Reliability** block for each graded dimension (task success and tool-selection accuracy). A pooled rate cannot tell a benchmark where every case is 66% stable from one where two cases always pass and a third always fails; the block therefore reports `pass@1` (trial-level), `pass@k` (cases with at least one pass), and `pass^k` (cases that pass every trial), plus the flaky cases whose trials disagreed and the hardest cases by pass rate. The header also shows trial coverage (`completed / total`, unscored, timeouts) and the Reliability block prints **strict pass@1** beside the graded-only figure: an error or timeout stays in the denominator, so a model that times out on hard cases cannot outrank one that finishes and fails. All of it is computed from the stored trials at render time, so reports written before this feature gain the new view without being regenerated. `dsh eval run` exits nonzero if *any* trial fails, not only when every trial does.

`dsh eval report run.json --brief` prints a compact terminal summary instead: trial coverage, per-trial tool/step/token/cost figures, the task rate with pass@k/pass^k, the error-inclusive strict pass@1, the bootstrap interval, the pooled hallucination rate with its verdict count, and the judge-failure count with the offending case ids (brief shows up to five, the full report up to ten). The per-trial table is omitted so a hundred-trial run still fits on one screen.

`dsh eval dashboard a.json [b.json ...] --out report.html [--metric strictPassAt1]` writes a standalone HTML view (the metric flag applies to the 3+ run leaderboard only):
summary cards for coverage, pass@1/pass@k, latency p95 and cost, followed by
reliability, precision, judge/script agreement, a bounded judge-error summary
and a per-trial table. It has no
external CSS, fonts or scripts, respects the OS light/dark preference, and
HTML-escapes benchmark ids, case ids and error strings — an agent-produced
error message cannot inject markup into the page. Every file output (run JSON,
Markdown, CSV, HTML) is staged and renamed into place, so an interrupted write
cannot leave a truncated report. Supplying a second run adds a
comparison table built from the same rows as `dsh eval compare`, including
signed `B − A` deltas and the Bonferroni-corrected paired inference rows. Three
or more runs instead produce a leaderboard page using the same ranking as
`dsh eval leaderboard`, with task/strict/tool/judge/hallucination rates and gap to leader;
`--metric strictPassAt1` ranks that page by the error-inclusive rate too.
All paths share one escaped, self-contained stylesheet.

A **Precision** block follows Reliability in the full report. It bootstraps the observed task/tool rates over the graded trials with the run's `seed` (2000 seeded resamples by default), printing a 95% percentile interval beside each rate and a `n=` count. A single trial reports the rate without an interval, since no resample can create uncertainty from one observation. The block also prints latency `p50/p95` from the trial metrics. This makes a three-trial smoke run look like the weak evidence it is instead of a precise-looking percentage.

The **Judge / script agreement** block pairs scripted `taskSuccess` with the
judge's "no hallucination" verdict on trials carrying both. It prints observed
agreement and Cohen's kappa, which subtracts the agreement expected from the two
marginals — an LLM judge that passes everything can otherwise look impressive
when the scripted checks pass everything too. Trials with an unusable verdict or
no check are excluded, and the block is omitted when no trial has both signals.
The same one-line statistic appears in `--brief` output.

## Comparison

`dsh eval compare run-v1.json run-v2.json` renders both runs as a markdown table: benchmark/model identity, completed trials, steps, tool/task/tool-selection rates, pass@k and pass^k for both grading dimensions, invalid calls, retries, tokens, cost, and latency, with signed `B - A` deltas. A `judge config (model/maxScore)` row makes incompatible judge scales explicit (`scale mismatch`) instead of letting raw scores be read as comparable. When both runs complete the same case x trial keys, the table appends paired statistics: trial count, win/lose/tie on the first available metric (task success, tool selection accuracy, or final-answer score), and mean `B - A` deltas for steps, tokens, and judge score. Each run's `seed` is both recorded provenance and injected into every trial as `DSH_EVAL_SEED`; determinism still depends on the harness reading that variable.

Because a paired eval sample is small and its deltas are not normal, the paired block also carries inference rather than point estimates alone: an exact two-sided **sign test** over the discordant pairs (ties drop out, as the test requires) for the primary metric, and a seeded **bootstrap interval** beside each mean delta. Nothing is assumed about the shape of the delta distribution, and the PRNG seed is fixed, so re-running `compare` on the same reports prints a byte-identical table. The sign-test p-value and every printed interval form one inference family, corrected together by **Bonferroni** at family-wise `alpha = 0.05`: the p row is labelled with the family size it was multiplied by, and each interval is widened to `1 - 0.05/k` confidence (for example, 98.8% when the p-value and three intervals are all present). A sign test still needs discordant pairs to say anything — when every pair ties it reports `p = 1`. A **power row** now states the best corrected p-value the current sample could ever produce and, when it cannot reach `alpha`, the minimum number of discordant pairs required (6 with one comparison, 8 with the usual four), so `p = 1` is no longer mistaken for evidence of no difference. `validate` warns before a run whose maximum possible pairs fall below that floor.

`dsh eval compare` also appends **Paired case outcomes**: every completed
case x trial classified on the same primary metric as the sign test, with
candidate wins listed before losses, capped at 20 rows. This makes a
significant p-value traceable to the specific cases responsible. The two-run
HTML dashboard shows the same discordant cases under **Changed cases**, and
adds a **Confirmed case changes** table for cases whose per-case corrected
significance is conclusive.

**Per-case paired significance** goes one step further: it aggregates those
trial outcomes by case, runs an exact sign test for each case, and corrects
across the tested cases as a separate Bonferroni family. The markdown block
lists only confirmed improvements/regressions (capped at 20 rows); `--json`
emits every case with `pairs`, `wins`, `losses`, `adjustedP`, `detectable`,
`requiredPairs` and its `verdict`. Power is evaluated against the whole case
family: with many cases tested at once, even a clean sweep may need more
discordant pairs to clear the corrected threshold. Those cases are labelled
`underpowered` and the report states how many pairs the family requires, so a
small win is never mistaken for a proven fix.

## Judge calibration

Agreement and kappa answer "do the judge and the scripted check decide the
same thing?"; calibration answers "is the judge's score actually useful for
ranking?" `computeCalibration` (rendered in full reports and the HTML
dashboard, and summarized in `--brief`) reports the mean normalized judge score
on scripted passes and failures, their separation, a ranking-accuracy score
equivalent to AUC (ties count as half), and a Brier score (mean squared error
against the scripted verdict, lower is better). It also lists up to five cases where the
two views disagree, so a rubric can be corrected from concrete examples instead
of a single aggregate number. Trials with a null score still contribute via
their hallucination flag; trials with neither signal are counted as ungraded
rather than guessed.

## Benchmark preflight

`dsh eval validate benchmark.yaml` parses a benchmark exactly as `run` does,
then prints a summary of cases, trials, concurrency, timeout, seed, judge,
replay and pricing. It also warns about configurations that run but produce
weak evidence: no scripted expectations, no checks or tool constraints, a judge
without gold answers, shell checks in an untrusted file, or replay runs that
will need `rejudge` for judge scores. Catching these before a run avoids
spending tokens on a benchmark that cannot answer its own question.

## Leaderboard

`dsh eval leaderboard a.json b.json c.json ...` ranks any number of runs by
pooled task success, with strict pass@1, tool selection, normalized judge
score, hallucination rate, cost, latency and a gap-to-leader column. Pass
`--metric strictPassAt1` to rank by the error-inclusive rate instead; JSON
reports carry the chosen metric as `rankedBy`. Ties share a rank and missing
metrics sort last instead of being invented. It is explicitly a screening
view: the output points users back to `dsh eval compare` for paired inference
between two close runs.

## CI quality gate

`dsh eval gate candidate.json --baseline base.json --max-drop 0.05` turns a run
comparison into a build verdict. It checks completed-trial and unscored-trial
counts, then task success, tool selection accuracy, strict pass@1 and judge
score. Rates and judge scores are all normalized to 0..1 (the score is divided
by its run's `maxScore`), so one tolerance applies to every quality metric. The
command prints a markdown PASS/FAIL table and exits 1 on any regression beyond
the tolerance, making it suitable as a required CI step. It also lists
**confirmed case regressions**: cases whose paired evidence survives the
per-case Bonferroni family, so a CI log points at the specific cases to fix.
Each case needs several trial pairs to be confirmable — with the usual one
trial per case, no case can clear the corrected threshold. In significance
mode a confirmed case regression also fails the gate, so a PASS report can
never advertise one.

`--max-segment-drop 0.02` adds one task-success and one judge-score row for
each tag present in both runs. A regression confined to a single tag is caught
even when the pooled rate stays flat; tags that exist on only one side are
skipped because appearing or disappearing is not a drop. Judge-score rows use
the score normalized by each run's `judge.maxScore`, so a different rubric scale
cannot masquerade as an improvement; reports without a recorded scale fall back
to the raw mean.

Optional `--max-cost-increase 0.1` and `--max-latency-increase 0.2` add
relative resource budgets, so a candidate that keeps quality but costs 2x more
still fails. Budget rows print absolute values with a relative delta; a missing
baseline metric skips that budget, while a missing candidate metric fails
closed. A tiny relative tolerance absorbs floating-point noise at 1e-9 of the
baseline without masking a real overrun. `--max-hallucination-increase 0.02` adds
an absolute (percentage-point) budget for the pooled hallucination rate, so a
candidate cannot trade factual reliability for a higher task score; a baseline
rate of zero tolerates no new hallucinations. Add `--json` to emit the same verdict
as a single JSON object (`passed`, thresholds, `checks`, `regressions`) for CI
dashboards and automation. `--require-significance` adds a paired-sign-test
row: a quality drop only fails the gate when the sign test confirms a
regression, while an unpaired, underpowered or otherwise undecidable comparison
fails closed rather than silently passing a noisy drop. Each of the four
quality metrics is tested independently, so a clean task-success result cannot
hide a tool-selection or judge-score regression.

When paired trials exist, the verdict also lists up to five case x trials that
flipped from pass to fail (or lost judge score), with case ids sanitized for
markdown, so a failing gate points at what to investigate instead of only a
percentage. Metrics absent from the baseline are treated as "baseline ungraded" and pass;
metrics absent from the candidate fail rather than being silently skipped. Pass
`--allow-incomplete` to ignore trial-coverage differences when a benchmark
intentionally varies its trial count.

## Replay (keyless CI)

A keyed run records every trial's session log under its `tempRoot`. Copy the
recorded trial trees into a `replay.dir` and rerun without credentials: the
spawned harness mounts `@deepseek-ai/dsh-llm-replay`, which reconstructs each
model stream from the recorded `assistant/chunk` events.

```yaml
replay:
  dir: ./recorded
```

The directory holds one tree per trial named `<caseId>-<trial>/`, with child
logs riding alongside: `recorded/fix-tests-001-1/session.v4.jsonl`. A missing
fixture fails that trial, and `judge` cannot be combined with `replay` in one
run. The runner loads its local `@deepseek-ai/dsh-llm-replay` peer. Use trusted recordings only, as recorded tool calls can still execute. Trace paths are re-read from the
report during re-judging and must be absolute `.jsonl` files inside `tempRoot`,
so an edited report cannot make the judge ship an arbitrary local file to an
LLM.

## Offline re-judging

Because `judge` and `replay` cannot share a run, judge a recorded run in a
second phase:

```sh
dsh eval rejudge recorded-run.json --out judged-run.json
```

`rejudge` loads the run's harvested traces and its persisted `caseInputs`,
rebuilds each verdict through the injected judge seam, and re-aggregates the
grading summary. Metrics, scripted grades, trial outcomes, and error details are
untouched; only `judge` verdicts and `grading` change. The input report is never
overwritten (`--out` must differ). Reports written before `caseInputs` existed
are rejected with a field-specific diagnostic rather than silently judged with
an empty prompt. `--only-missing` keeps trials that already carry a verdict and
calls the judge only for the rest, so a partially judged run can be completed
without paying for a full re-judge; it cannot be combined with a judge override,
which would relabel old verdicts with a new rubric.

A judge can be supplied or replaced at re-judge time, which is what makes the
replay workflow usable (a replay run has no stored judge config):

```sh
dsh eval rejudge recorded-run.json --out judged.json \
  --judge-model deepseek-v4 --judge-provider deepseek \
  --judge-rubric "Prefer concise, correct fixes." --judge-max-score 10
```

Only `--judge-model` is required to override; the other flags default to
`deepseek`, `10`, and no rubric. Passing any of them without `--judge-model` is
rejected rather than silently ignored. The effective config is written into the new
report. If a judge call fails, an already usable verdict is kept with a
`judgeError` marker instead of being erased by an outage. When that report is
later passed to `reproduce`, the replay uses the judge config recorded in the
report rather than the one in the benchmark YAML, so the compared scores use
the same rubric.

## Trial-level CSV export

`dsh eval export run.json [--out trials.csv]` flattens every trial into one CSV
row: case id, trial, status, error, scripted and judge verdicts, folded token
and latency metrics, cost, and the trace digest. Without `--out` the CSV goes
to stdout, plus `turns`, `toolSuccessRate`, `cacheReadTokens` and `contextTokens`
appended after the existing columns so positional readers keep their indices.
Agent-controlled strings have terminal control bytes stripped, then are CSV-escaped and prefixed with `'` when
they start with a spreadsheet formula marker, so a hostile case id cannot
execute on export or inject escape sequences into a terminal. The `tags` column holds a JSON array of the case's
dimensions, so segment membership survives spreadsheet round-trips. The
`anomalies` column holds outlier findings as JSON and `failureCluster` holds
the trial's primary-cause id, with `failureClusterLabel` appended after it for
the human-readable cause (for example the actual judge error text).

## Replaying a run

```sh
dsh eval reproduce recorded-run.json benchmark.yaml --out replay.json
```

`reproduce` replays a stored run with the seed, trial count and CLI overrides
recorded in it, and writes a second report (the baseline is never overwritten).
It first checks that the benchmark's digest still matches the one in the
baseline; a changed YAML is rejected rather than reported as a reproduction.
The CLI prints before/after completion counts, task-success rates and the
signed judge-score delta (when both runs are judged), plus cost, latency and
hallucination-rate drift when both sides recorded them, so a non-deterministic
agent is visible without diffing two JSON files.
`--allow-external-paths` and `--quiet` mirror the `run` command; with `--json`
stdout is only the comparison object, with no progress lines or signpost text.
Its `digestChecked` field is false for baseline reports written before digests
existed, so `digestMatches: true` there is not mistaken for a verified match.

To compare runs by dimension, `dsh eval segments base.json candidate.json`
prints a per-tag delta table for task success and judge score (plus a scale-normalized `Δ score %` column when judge scales are recorded), with `--json`
and `--out` options. Tags present in only one run get null deltas, so a newly
added dimension is not mistaken for a regression. The same deltas appear in
two-run HTML dashboards. Single-run report and dashboard segment tables also
break out tool-selection rate, mean cost and mean latency per tag; `report --json`
carries anomalies, failure
clusters (including judge call failures), segments, and structured judge/check
error lists for downstream
tooling.

## Importing external traces

`dsh eval import codex|claude-code <session.jsonl> --out run.json` imports a
Codex or Claude Code session log as a one-trial run with folded metrics:

- one synthesized turn (and step) per user message;
- assistant text, tool calls, and tool results mapped into the trace vocabulary;
- token usage is not part of either external format, so token and cost metrics stay zero.

The imported run drops into the same `report`/`compare` pipeline.

## Extension points

The runner is the only consumer today: `runBenchmark` takes a loaded benchmark and returns the run record, and the report module persists and renders it. The judge chat seam is injected by the host (a dsh-llm stream) and stubbed in tests, keeping the suite keyless.

## Model Experience

None, as the benchmark runner reads persisted session logs and spawns headless subprocesses without registering prompt sections, tool schemas, or any other model-facing behavior of its own.

#### KV Cache effect

None; this package neither assembles nor sends a provider request, so no request prefix exists for it to preserve or invalidate.

## Known Limitations and Deferred Work

- **Judge output is best-effort but no longer silent** — a failed or unparsable verdict carries `judgeError` and is counted in `grading.judgeFailures`; judge calls consume model quota outside the trial's measured cost.
- **Paired comparison pairs as-is** — trials pair by case id and trial index; `seed` is passed to each trial as `DSH_EVAL_SEED` and recorded as provenance, but determinism depends on the harness honoring it; per-arm leaderboards are not rendered.
- **Bonferroni is conservative** — it controls the family-wise error rate across the printed sign test and intervals without assuming independence, at the cost of wider intervals; a sign test also needs discordant pairs to say anything, so a run where every pair ties reports `p = 1`.
- **Replay binds by first-call order** — the replay plugin keys recorded scripts to live sessions by first-call order, so concurrent subagents replay non-deterministically.
- **Imported traces lack token usage** — Codex and Claude Code logs do not record provider usage, so imported runs report zero tokens and no cost.
- **Direct-child timeout only** — a timed-out trial kills the direct dsh process; on Windows its descendants may survive.
- **Windows launcher commands** — the spawned command runs without a shell, so `.cmd`/`.bat` shims need a direct executable or `node <path>` override (`--dsh "node C:/.../apps/cli/lib/bin.js"`).
