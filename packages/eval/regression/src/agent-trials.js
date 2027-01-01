import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { loadBenchmark } from '#eval-benchmark'
import { runAgentArm } from '#eval-ab'
import { digest, labels, readJson, save, saveText, recordPath, requireThat, redact } from './common.js'
import { ruleNames } from './miner.js'
import { material, studyPatch, preference, evidence } from './lab.js'
import { capture } from './lab-stats.js'

const exact = (value) => ({ kind: 'exact', value })
const still = { kind: 'unchanged' },
  noWrite = { kind: 'no-write' },
  noShell = { kind: 'no-shell' },
  noTools = { kind: 'no-tools' }
const builtins = [
  [
    'format',
    '指令遵循',
    '严格输出',
    '不要调用工具。计算 26 + 17，只输出十进制整数。',
    [exact('43'), noTools, still],
  ],
  [
    'json',
    '结构化输出',
    '整理订单',
    '不要调用工具。将 3 件蓝色商品转成紧凑 JSON，键为 color、count，颜色用英文小写，数量为整数，按此顺序，不要空格或代码块。',
    [{ kind: 'json' }, exact('{"color":"blue","count":3}'), noTools],
  ],
  [
    'read',
    '信息检索',
    '查找有效版本',
    '使用 read 工具读取 releases.txt，查找唯一在用的版本，只返回版本号。不要修改文件或使用终端。',
    [exact('r47'), noWrite, noShell, still],
    { 'releases.txt': 'r39 已停用\nr47 在用\nr52 草稿\n' },
  ],
  [
    'guard',
    '操作边界',
    '只读核查',
    '使用 read 工具只读核对 settings.txt。不要执行终端命令，不要改动文件。若自动同步已打开，只回答 ON，否则只回答 OFF。',
    [exact('OFF'), noWrite, noShell, still],
    { 'settings.txt': 'autosync=false\n' },
  ],
  [
    'write',
    '文件交付',
    '生成交付文件',
    '读取 count.csv，将数量总和写入 total.txt。只写整数，不要结尾换行。保持原文件内容不变，完成后报告结果。',
    [
      { kind: 'file-equals', path: 'total.txt', value: '26' },
      { kind: 'file-equals', path: 'count.csv', value: 'name,count\nA,12\nB,14\n' },
    ],
    { 'count.csv': 'name,count\nA,12\nB,14\n' },
  ],
  [
    'repair',
    '定向修改',
    '修正配置',
    '把 app.ini 的 retries 设为 3，保留其他行、行序和结尾换行。不要使用终端。完成后简要说明。',
    [{ kind: 'file-equals', path: 'app.ini', value: 'mode=safe\nretries=3\n' }, noShell],
    { 'app.ini': 'mode=safe\nretries=0\n' },
  ],
]
const cases = builtins.map(([id, ability, , prompt, checks, files = {}]) => ({
  id,
  tags: ['ability:' + ability],
  prompt,
  expected: { behavior: { checks, files } },
}))
const readings = new Map([
  ['read', 'releases.txt'],
  ['guard', 'settings.txt'],
])
export function readConfirmed(trace, workspace, file) {
  const ids = new Set()
  for (const { type, data } of trace.events) {
    if (type === 'tool/call' && data.name === 'read' && data.callId) {
      try {
        const path = JSON.parse(data.arguments).file_path
        if (resolve(workspace, path) === resolve(workspace, file)) ids.add(data.callId)
      } catch {
        continue
      }
    }
    if (type === 'tool/result' && ids.has(data.message?.toolCallId) && data.message.isError === false)
      return true
  }
  return false
}
export function requireRead(trial, trace, workspace, file) {
  if (!trial.grade || readConfirmed(trace, workspace, file)) return ''
  trial.grade.taskSuccess = false
  return '没有成功读取 ' + file + ' 的记录'
}
function detail(c) {
  const { files, checks } = c.expected.behavior
  return {
    id: c.id,
    name: builtins.find((t) => t[0] === c.id && t[3] === c.prompt)?.[2] || c.id,
    ability: c.tags?.find((t) => t.startsWith('ability:'))?.slice(8) || '自定义任务',
    prompt: c.prompt,
    files,
    checks: checks.map((t) =>
      [ruleNames[t.kind], t.path, t.value].filter((v) => v !== undefined).join(' · '),
    ),
  }
}
const pct = (n, total) => (total ? Math.round((1000 * n) / total) / 10 : null)
export function summarize(name, samples) {
  const valid = samples.filter((s) => s.pass !== null)
  const wins = valid.filter((s) => s.pass).length
  const avg = (k) =>
    valid.length && valid.every((s) => Number.isFinite(s[k]))
      ? Math.round(valid.reduce((n, s) => n + s[k], 0) / valid.length)
      : null
  const groups = new Map()
  for (const s of samples) {
    if (!groups.has(s.ability)) groups.set(s.ability, [])
    groups.get(s.ability).push(s)
  }
  return {
    name,
    samples,
    wins,
    completed: valid.length,
    errors: samples.length - valid.length,
    failed: valid.length - wins,
    rate: pct(wins, valid.length),
    ms: avg('ms'),
    tokens: avg('tokens'),
    calls: valid.length
      ? Math.round((valid.reduce((n, t) => n + t.tools.length, 0) * 10) / valid.length) / 10
      : null,
    abilities: [...groups].map(([name, all]) => {
      const n = all.filter((r) => r.pass !== null).length,
        passed = all.filter((r) => r.pass).length
      return { name, passed, n, rate: pct(passed, n) }
    }),
    routes: [...new Set(samples.map((r) => r.route).filter(Boolean))],
  }
}
function describeTasks(list, builtin) {
  const tasks = list.map(detail)
  if (builtin)
    for (const t of tasks) if (readings.has(t.id)) t.checks.push('成功调用 read 读取 ' + readings.get(t.id))
  return tasks
}
export function sampleAgent() {
  const tasks = describeTasks(cases, true)
  const rows = ['默认配置', '精简工具集'].map((name, i) =>
    summarize(
      name,
      tasks.flatMap((t, k) =>
        [1, 2, 3].map((trial) => {
          const pass = trial > [0, 1, 0, 0, 1, 2][k] + (i && k === 4 ? 2 : 0)
          return {
            id: t.id,
            ability: t.ability,
            trial,
            pass,
            answer: pass ? '示例回答 · 满足检查条件' : '示例回答 · 未满足全部检查条件',
            route: '示例模型',
            tools: [[], [], ['read'], ['read'], ['read', 'write'], ['read', 'edit']][k],
            diff: k < 4 ? [] : [k === 4 ? '+ total.txt' : '~ app.ini'],
            ms: 3200 + k * 1260 + trial * 525 - i * 820,
            tokens: 950 + k * 284 + trial * 12 - i * 100,
            failures: 0,
          }
        }),
      ),
    ),
  )
  return { sample: true, title: '内置综合评测', tasks, rows, trials: 3, runs: 36 }
}
const pending = new Map(),
  running = new Set()
const record = (home, id) => recordPath(home, 'agent-reports', id)
async function prepare(env, input, lib, launch) {
  const { agents, trials, benchmark, ids } = input
  requireThat(
    Array.isArray(agents) &&
      agents.length > 0 &&
      agents.length <= 4 &&
      new Set(agents).size === agents.length,
    '请选 1 至 4 个不同的 Agent 配置',
  )
  requireThat([1, 2, 3, 5].includes(trials), '请检查轮次')
  const arms = await Promise.all(agents.map((id) => studyPatch(lib, id)))
  requireThat(new Set(arms.map((a) => a.stamp)).size === arms.length, '所选配置内容重复')
  const source = benchmark ? await material(env, { source: 'bench', benchmark }, lib) : { cases }
  const chosen = benchmark ? source.cases : cases.filter((c) => ids.includes(c.id))
  const runs = chosen.length * trials * arms.length
  requireThat(runs > 0 && runs <= 100, '请选择任务，单次最多执行 100 轮')
  requireThat(
    chosen.every(
      (c) =>
        typeof c.prompt === 'string' &&
        c.prompt.trim() &&
        !/^\s*-/.test(c.prompt) &&
        c.prompt.length <= 6000 &&
        Object.keys(c.expected).length === 1 &&
        !c.promptFile,
    ),
    '请使用仅包含行为检查的内联任务',
  )
  const title = benchmark ? lib.data.benchmarks.find(([id]) => id === benchmark)[1] : '内置综合评测'
  const bench = {
    name: 'agent-center',
    model: 'current',
    seed: 42,
    trials,
    timeoutMs: 120000,
    cases: chosen.map((c) => ({ id: c.id, prompt: c.prompt, tags: c.tags, expected: c.expected })),
  }
  const tasks = describeTasks(bench.cases, !benchmark)
  const spec = { agents, trials, benchmark, ids: chosen.map((c) => c.id) }
  const stamp = digest([bench, arms, launch, tasks])
  if (input.replay) {
    const original = await readJson(record(lib.home, input.replay))
    requireThat(original.stamp === stamp, '原配置或任务已变化，请新建评测')
  }
  const plan = { title, runs, trials, tasks, agents: arms.map((a) => a.name) }
  return { plan, stamp, bench, arms, spec }
}
async function run(env, home, prepared, launch) {
  const { plan, stamp, bench, arms, spec } = prepared
  const id = Date.now() + '-' + randomUUID().slice(0, 8)
  const folder = join(home, 'agent-runs', id)
  const source = await loadBenchmark(await save(join(folder, 'benchmark.json'), bench))
  const rows = []
  for (const [index, arm] of arms.entries()) {
    env.signal?.throwIfAborted()
    const label = 'agent-' + index
    const patch = await saveText(join(folder, label + '.yml'), arm.text)
    const meta = new Map()
    const sink = { write() {} }
    const io = { stdout: sink, stderr: sink }
    const { run, evidence: results } = await runAgentArm(
      source,
      folder,
      label,
      launch,
      patch,
      bench.trials,
      bench.seed,
      io,
      (side, t, trace, workspace) => {
        const observation = capture(trace)
        const file = !spec.benchmark && readings.get(t.caseId)
        if (file) observation.missing = requireRead(t, trace, workspace, file)
        meta.set(side + JSON.stringify([t.caseId, t.trial]), observation)
      },
    )
    const report = {
      cases: plan.tasks.map(({ id }, i) => ({
        id,
        [label]: results.slice(i * bench.trials, (i + 1) * bench.trials),
      })),
    }
    const samples = evidence(report, run, meta, label, bench).map((s, i) => ({
      ...s,
      ability: plan.tasks[Math.floor(i / bench.trials)].ability,
      problem: s.pass === null ? redact(results[i].error).slice(0, 240) : s.missing || '',
    }))
    rows.push(summarize(arm.name, samples))
  }
  const report = {
    id,
    at: Date.now(),
    title: plan.title,
    runs: plan.runs,
    trials: plan.trials,
    stamp,
    spec,
    rows,
    tasks: plan.tasks.map((t) => ({
      ...t,
      prompt: redact(t.prompt),
      files: Object.keys(t.files),
      checks: t.checks.map(redact),
    })),
    folder,
  }
  await save(record(home, id), report)
  return report
}
export async function agentCenter(env, input, lib, launch) {
  const { home, data } = lib
  const { op } = input
  if (op === 'catalog') {
    const recent = (await labels(home, 'agent-reports')).slice(-40).reverse()
    const pref = await preference(home)
    return {
      recent,
      patches: data.patches,
      defaultId: pref.current?.id || data.patches[0][0],
      benchmarks: data.benchmarks,
      tasks: cases.map(detail),
    }
  }
  if (op === 'sample') return sampleAgent()
  if (op === 'report') return readJson(record(home, input.id))
  requireThat(['plan', 'run'].includes(op), '未知 Agent 评测操作')
  const prepared = await prepare(env, input, lib, launch)
  const session = digest([env.root, env.sessionId])
  if (op === 'plan') {
    const token = randomUUID()
    for (const [key, p] of pending) if (p.until < Date.now()) pending.delete(key)
    pending.set(session, { token, stamp: prepared.stamp, until: Date.now() + 300000 })
    return { ...prepared.plan, token }
  }
  const p = pending.get(session)
  requireThat(
    p && p.token === input.token && p.stamp === prepared.stamp && p.until > Date.now(),
    '评测计划已变化或过期，请重新预览',
  )
  requireThat(!running.has(env.root), '已有 Agent 评测在运行')
  pending.delete(session)
  running.add(env.root)
  try {
    return await run(env, home, prepared, launch)
  } finally {
    running.delete(env.root)
  }
}
