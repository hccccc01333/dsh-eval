import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { basename, join, relative, resolve, sep } from 'node:path'
import type { EvalIo } from './index.ts'
import type { EvalStartupValues } from './command.ts'
import type { EvalTrialResult, EvalTrace } from './types.ts'
import { splitArgv } from './argv.ts'
import { loadBenchmark } from './benchmark.ts'
import { aggregateGrading, runBenchmark } from './runner.ts'
import { aggregateMetrics } from './metrics.ts'
import { loadTrace, mergeTraces } from './trace.ts'
import { writeRunReport } from './report.ts'
import { esc, renderDashboard, table } from './dashboard.ts'
import { caseSegment } from './segments.ts'
import { configurationDiff } from './configuration.ts'
import { factors, selectCases, diagnoseCase, type Verdict } from './impact.ts'

const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
export async function changes(root: string, files: Record<string, string>) {
  const missing = new Set(Object.keys(files))
  const diff: string[] = []
  async function visit(prefix: string) {
    const dir = join(root, prefix)
    if (!(await lstat(dir)).isDirectory()) throw new Error('workspace replaced')
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const name = prefix + entry.name
      if (entry.isDirectory()) {
        await visit(name + '/')
        continue
      }
      const existed = missing.delete(name)
      if (!entry.isFile()) {
        diff.push('special ' + name)
        continue
      }
      if (!existed) {
        diff.push('+ ' + name)
        continue
      }
      const digest = createHash('sha256')
      for await (const chunk of createReadStream(join(root, name))) digest.update(chunk)
      if (digest.digest('hex') !== hash(files[name]!)) diff.push('~ ' + name)
    }
  }
  await visit('')
  for (const name of missing) diff.push('- ' + name)
  return diff.sort()
}

async function inspectTrial(
  out: string,
  root: string,
  item: EvalTrialResult,
  files: Record<string, string>,
  observe?: (trace: EvalTrace, workspace: string) => void,
) {
  const workspace = join(root, caseSegment(item.caseId) + '-' + item.trial, 'workspace')
  const local = (path: string) => relative(out, path).split(sep).join('/')
  const logs = item.tracePaths ?? []
  const tools: string[] = []
  let diff: string[] = []
  try {
    diff = await changes(workspace, files)
    const traces = await Promise.all(logs.map((path) => loadTrace(path)))
    if (traces.length) {
      const merged = mergeTraces(traces)
      observe?.(merged, workspace)
      for (const event of merged.events) if (event.type === 'tool/call') tools.push(event.data.name)
    }
    if (item.status === 'completed') {
      if (item.timedOut || item.exitCode !== 0)
        throw new Error(item.timedOut ? 'timeout' : 'exit ' + item.exitCode)
      for (const trace of traces) {
        const end = trace.events.filter((e) => e.type === 'turn/start' || e.type === 'turn/end').at(-1)
        if (end?.type !== 'turn/end' || end.data.reason.kind !== 'completed')
          throw new Error('incomplete turn')
      }
    }
  } catch (error) {
    item.status = 'error'
    item.error = String(error)
    delete item.grade
    delete item.metrics
  }
  return {
    trial: item.trial,
    timedOut: item.timedOut,
    exitCode: item.exitCode,
    pass: item.grade?.taskSuccess ?? null,
    error: item.error,
    tools,
    diff,
    workspace: local(workspace),
    traces: logs.map(local),
    sha256: item.traceSha256,
  }
}

type AbOptions = Extract<EvalStartupValues, { kind: 'ab' }>
export async function runAb(options: AbOptions, io: EvalIo): Promise<number> {
  if (options.daily && !options.track) throw new Error('--daily requires --track')
  if (options.track && !options.plan) {
    const { track } = await import('../regression/src/profile.js')
    return track(options, io)
  }
  return executeAb(options, io)
}

export async function executeAb(
  options: AbOptions,
  io: EvalIo,
  reserve?: (plan: {
    benchmarkSha256: string
    patches: string[]
    runs: number
    maxExtraRuns: number
  }) => Promise<void>,
  onTrace?: (label: string, trial: EvalTrialResult, trace: EvalTrace) => void,
) {
  const source = await loadBenchmark(options.benchmarkPath)
  const bench = { ...source }
  if (
    bench.replay ||
    bench.judge ||
    bench.profile !== 'headless' ||
    bench.command.join(' ') !== 'dsh' ||
    bench.cases.some((c) => !c.expected?.behavior)
  )
    throw new Error('ab requires a headless behavior benchmark without launcher overrides, replay or judge')
  const trials = options.trials ?? bench.trials
  const seed = options.seed ?? bench.seed
  if (!Number.isSafeInteger(seed + (trials - 1))) throw new Error('unsafe trial seed')
  const command = splitArgv(options.dsh ?? 'dsh')
  if (!command[0]) throw new Error('missing DSH launcher')
  const out = resolve(options.out)
  const patches = await Promise.all([options.a, options.b].map((path) => readFile(path)))
  const edits = factors(patches[0]!, patches[1]!)
  const plan = selectCases(source, edits, !!options.affected)
  const selected = source.cases.filter((_, i) => plan.cases[i]!.selected)
  const extra = options.confirmTrials ?? 0
  if (!Number.isInteger(extra) || extra < 0 || extra > 10 || !Number.isSafeInteger(seed + trials - 1 + extra))
    throw Error('追加复测轮数范围为 0 至 10，随机种子不得溢出')
  const selection = {
    confirmTrials: extra,
    ...plan,
    benchmarkSha256: source.sourceSha256!,
    patches: patches.map(hash),
    trials,
    seed,
    selected: selected.length,
    total: source.cases.length,
    runs: 2 * selected.length * trials,
    maxExtraRuns:
      2 * extra * selected.length +
      (options.diagnose && edits.some((e) => e.variant)
        ? (1 + edits.filter((e) => e.variant).length) * trials * selected.length
        : 0),
  }
  await reserve?.(selection)
  await mkdir(out, { mode: 0o700 })
  await writeFile(join(out, 'selection.json'), JSON.stringify(selection, null, 2) + '\n')
  io.stdout.write(
    `选中 ${selection.selected}/${selection.total} · ${selection.runs} 次执行 · 最多额外 ${selection.maxExtraRuns} 次复测 ${plan.fallback}\n`,
  )
  if (options.plan) return 0
  bench.cases = selected
  async function arm(label: string, bytes: Buffer, subset = selected, rounds = trials, first = seed) {
    const patch = join(out, label + '.yml')
    await writeFile(patch, bytes, { mode: 0o600, flag: 'wx' })
    const input =
      subset.length === source.cases.length
        ? source
        : {
            ...source,
            cases: subset,
            sourceSha256: hash(JSON.stringify([source.sourceSha256, subset.map((c) => c.id)])),
          }
    const { run, evidence } = await runAgentArm(
      input,
      out,
      label,
      command,
      patch,
      rounds,
      first,
      io,
      (side, trial, trace) => onTrace?.(side, trial, trace),
    )
    return {
      run,
      evidence,
      config: {
        name: label === 'a' || label === 'b' ? basename(options[label]) : label,
        sha256: hash(bytes),
      },
    }
  }
  const a = await arm('a', patches[0]!)
  const b = await arm('b', patches[1]!)
  const cases = bench.cases.map((c, i) => {
    const left = a.evidence.slice(i * trials, (i + 1) * trials)
    const right = b.evidence.slice(i * trials, (i + 1) * trials)
    const wins = (r: typeof left) => r.filter((x) => x.pass).length
    const delta = wins(right) - wins(left)
    const status: 'error' | 'improved' | 'regressed' | 'stable' = [left, right].some((r) =>
      r.some((x) => x.pass === null),
    )
      ? 'error'
      : delta > 0
        ? 'improved'
        : delta < 0
          ? 'regressed'
          : 'stable'
    return {
      id: c.id,
      status,
      prompt: c.prompt,
      abilities: c.tags?.some((t) => /^ability:.+/.test(t))
        ? c.tags.filter((t) => /^ability:.+/.test(t)).map((t) => t.slice(8))
        : c.expected!.behavior!.checks.map((rule) => rule.kind),
      initialSha256: hash(JSON.stringify(c.expected!.behavior!.files)),
      a: left,
      b: right,
    }
  })
  const counts = { improved: 0, regressed: 0, stable: 0, error: 0 }
  for (const row of cases) counts[row.status as keyof typeof counts]++
  const regressions = selected.filter((_, i) => cases[i]!.status === 'regressed')
  const probes = edits.filter((e) => e.variant)
  const diagnosis: { caseId: string; factor: string; status: Verdict; reason: string; report?: string }[] = []
  let probeError = false
  if (regressions.length) {
    if (options.diagnose && probes.length) {
      const control = await arm('control', patches[0]!, regressions)
      for (const [i, factor] of probes.entries()) {
        const name = 'probe-' + (i + 1)
        const probe = await arm(name, factor.variant!, regressions)
        if ([...control.evidence, ...probe.evidence].some((e) => e.pass === null)) probeError = true
        for (const c of regressions)
          diagnosis.push({ ...diagnoseCase(factor, c.id, control, probe, a, b), report: name + '.json' })
      }
    }
    for (const c of regressions) {
      if (!edits.length) {
        const observed = (run: typeof a.run) => ({
          ...run,
          cases: run.cases.filter((row) => row.caseId === c.id),
        })
        const leads = configurationDiff(observed(a.run), observed(b.run)).filter(
          (row) => row.kind !== 'unknown',
        )
        for (const change of leads)
          diagnosis.push({
            caseId: c.id,
            factor: change.group + '.' + change.name,
            status: 'lead',
            reason: '快照有变化，无法从补丁独立复测',
          })
        if (!leads.length)
          diagnosis.push({ caseId: c.id, factor: '—', status: 'insufficient', reason: '补丁相同或无法拆分' })
      }
      for (const f of edits) {
        if (!options.diagnose || !f.variant)
          diagnosis.push({
            caseId: c.id,
            factor: f.name,
            status: 'lead',
            reason: f.variant ? '待开启 --diagnose 复测' : '需手动隔离该配置',
          })
      }
    }
  }
  await writeFile(join(out, 'diagnosis.json'), JSON.stringify(diagnosis, null, 2) + '\n')
  const recheck = new Map<string, { seed: number; a: typeof a.evidence; b: typeof b.evidence }>()
  if (extra) {
    const targets = selected.filter((_, i) => {
      const c = cases[i]!
      return (
        c.status !== 'error' &&
        (c.status === 'regressed' || [c.a, c.b].some((arm) => new Set(arm.map((t) => t.pass)).size > 1))
      )
    })
    if (targets.length) {
      const first = seed + trials
      const control = await arm('verify-a', patches[0]!, targets, extra, first)
      const candidate = await arm('verify-b', patches[1]!, targets, extra, first)
      for (const [i, c] of targets.entries()) {
        const take = (data: typeof a.evidence) => data.slice(i * extra, (i + 1) * extra)
        const pair = { seed: first, a: take(control.evidence), b: take(candidate.evidence) }
        if ([...pair.a, ...pair.b].some((t) => t.pass === null)) probeError = true
        recheck.set(c.id, pair)
      }
    }
  }
  const summary = {
    createdAt: Date.now(),
    model: bench.model,
    executed:
      selection.runs +
      2 * extra * recheck.size +
      (options.diagnose && probes.length && regressions.length
        ? (1 + probes.length) * regressions.length * trials
        : 0),
    probeError,
    selection,
    diagnosis,
    configuration: configurationDiff(a.run, b.run),
    benchmarkSha256: bench.sourceSha256,
    seed,
    trials,
    a: a.config,
    b: b.config,
    counts,
    cases: cases.map((c) => ({ ...c, recheck: recheck.get(c.id) })),
  }
  await writeFile(join(out, 'comparison.json'), JSON.stringify(summary, null, 2) + '\n')
  const snapshots = (run: typeof a.run) =>
    run.cases.map((item) => ({
      caseHash: hash(item.caseId),
      trial: item.trial,
      snapshot: item.snapshot,
    }))
  await writeFile(
    join(out, 'configuration.json'),
    JSON.stringify(
      { version: 1, a: snapshots(a.run), b: snapshots(b.run), changes: summary.configuration },
      null,
      2,
    ) + '\n',
  )
  const cell = (r: (typeof a.evidence)[number]) => {
    const links = r.traces
      .map((p, i) => `<a href="${p.split('/').map(encodeURIComponent).join('/')}">轨迹 ${i + 1}</a>`)
      .join(' ')
    const verdict = r.error ? (r.timedOut ? '超时' : '执行错误') : r.pass ? '通过' : '失败'
    return `<td><span class="pill ${r.pass ? 'completed' : 'error'}">${verdict}</span> ${links}<br>${esc(r.tools.join(' → ') || '无工具')}<br>${esc(r.diff.join(', ') || '无文件变化')}</td>`
  }
  const label = { improved: '改善', regressed: '退化', stable: '持平', error: '执行错误' }
  const sections = cases
    .map((c) => {
      const passes = (r: typeof c.a) => r.filter((x) => x.pass).length + '/' + trials
      const rows = c.a.map((r, i) => `<td>${seed + i}</td>${cell(r)}${cell(c.b[i]!)}`)
      return `<details class="scenario ${c.status}"><summary><span class="mark">${label[c.status]}</span><strong>${esc(c.prompt)}<code>${esc(c.id)}</code></strong><b>${passes(c.a)}</b><span>→</span><b>${passes(c.b)}</b></summary>${table(['种子', 'A 基线', 'B 候选'], rows, '执行证据')}</details>`
    })
    .join('')
  const filters = Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(
      ([key, count]) =>
        `<label><input type="radio" name="result" id="${key}">${label[key as keyof typeof label]} ${count}</label>`,
    )
    .join('')
  const headline = `改善 ${counts.improved} · 退化 ${counts.regressed} · 持平 ${counts.stable} · 执行错误 ${counts.error}`
  const panel = `<section class="trials"><div class="blocktitle"><h2>用例对照</h2><div class="switches"><label><input type="radio" name="result" checked>全部 ${cases.length}</label>${filters}</div></div>
    <div class="panel">${sections}</div>
    <div class="small">展开用例查看工具、文件和轨迹。通过次数按 A → B 排列。　<a href="comparison.json">完整结果</a>　<a href="configuration.json">配置快照</a></div>
    <details class="small"><summary>查看配置文件与摘要</summary>A　${esc(a.config.name)} · ${a.config.sha256.slice(0, 12)}<br>B　${esc(b.config.name)} · ${b.config.sha256.slice(0, 12)}</details></section>`
  const verdicts = { reproduced: '已复现', lead: '待验证', insufficient: '证据不足' }
  const why = table(
    ['用例', '选例结果', '匹配的配置项'],
    plan.cases.map(
      (c) =>
        `<td>${esc(c.id)}</td><td>${c.selected ? '选中' : '跳过'}</td><td>${esc(c.matches.join('、') || plan.fallback || '已声明无关联')}</td>`,
    ),
    '选例说明',
  )
  const diagnosisPanel = diagnosis.length
    ? `<section><div class="blocktitle"><h2>退化定位</h2><a href="diagnosis.json">复测证据</a></div><div class="panel">${table(
        ['用例', '单一因素', '结论', '依据'],
        diagnosis.map(
          (d) =>
            `<td>${esc(d.caseId)}</td><td>${esc(d.factor)}</td><td>${verdicts[d.status]}</td><td>${esc(d.reason)} ${d.report ? `<a href="control.json">对照</a> · <a href="${d.report}">复测</a>` : ''}</td>`,
        ),
        '单因素复测',
      )}</div><p class="small">已复现仅指本次条件下可独立触发，不排除其他影响。</p></section>`
    : ''
  const selectionPanel = `<details class="panel" style="margin-top:16px"><summary>选中 ${selected.length} / ${source.cases.length} 条用例　${esc(plan.fallback || '按配置依赖筛选')}</summary>${why}</details>`
  await writeFile(
    join(out, 'index.html'),
    renderDashboard([a.run, b.run]).replace(
      '<!--paired-evidence-->',
      () => selectionPanel + panel + diagnosisPanel,
    ),
  )
  io.stdout.write(headline + '\n' + join(out, 'index.html') + '\n')
  return counts.error || probeError ? 2 : options.gate && counts.regressed ? 1 : 0
}

/** Execute one isolated DSH configuration, shared by the Agent center and paired comparisons. */
export async function runAgentArm(
  input: Parameters<typeof runBenchmark>[0],
  out: string,
  label: string,
  command: readonly string[],
  patch: string,
  rounds: number,
  first: number,
  io: EvalIo,
  onTrace: (label: string, trial: EvalTrialResult, trace: EvalTrace, workspace: string) => void,
) {
  const run = await runBenchmark(input, {
    tempRoot: out,
    requireActivation: true,
    trials: rounds,
    seed: first,
    concurrency: 1,
    command: [...command, '--patch', patch],
    onProgress: (_, n, total) => io.stderr.write(label.toUpperCase() + ' ' + n + '/' + total + '\n'),
  })
  const evidence = []
  for (const [i, item] of run.cases.entries()) {
    const files = input.cases[Math.floor(i / rounds)]!.expected!.behavior!.files
    evidence.push(
      await inspectTrial(out, run.tempRoot, item, files, (trace, workspace) =>
        onTrace(label, item, trace, workspace),
      ),
    )
  }
  run.aggregate = aggregateMetrics(run.cases.flatMap((c) => (c.metrics ? [c.metrics] : [])))
  run.grading = aggregateGrading(run.cases)
  await writeRunReport(run, join(out, label + '.json'))
  return { run, evidence }
}
