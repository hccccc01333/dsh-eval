// The host indexes local assets. Web requests carry catalog IDs and scalar settings,
// never paths, shell commands, arbitrary launchers, or Cordis patches.
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { dirname, join, resolve, relative, isAbsolute } from 'node:path'
import { mkdir, readdir, realpath } from 'node:fs/promises'
import { digest, readJson, readText, save, saveText, requireThat, recordPath, redact } from './common.js'
import { profileCommand, track } from './profile.js'
import { runSuite, showRun, overview, compare } from './engine.js'
import { fixtureBackend, apiBackend } from './backends.js'
import { loadBenchmark } from '#eval-benchmark'

const presets = [
  ['默认配置', []],
  ['停用项目指令', [{ id: 'agent-instructions', disabled: true }]],
  ['停用 Skill 工具', [{ id: 'tool-skill', disabled: true }]],
  ['停用写入工具', [{ id: 'tool-write', disabled: true }]],
]
const reserved = new Set()
const confirmations = new Map()
const paid = ['ab', 'run', 'reproduce', 'rejudge', 'api', 'tick']
const operations = [
  'catalog',
  'archive',
  'import',
  'fixture',
  'validate',
  'provenance',
  'report',
  'compare',
  'gate',
  'segments',
  'dashboard',
  'leaderboard',
  'export',
  'regressionGate',
  ...paid,
]
export function launcher({ config, ctx }) {
  if (config.studioLauncher) return config.studioLauncher
  // A separately installed plugin is sometimes outside the desktop host's node_modules.
  const cli = process.argv[1]
  if (cli && /[\\/]@deepseek-ai[\\/]dsh[\\/]lib[\\/]bin\.js$/i.test(cli)) return [process.execPath, cli]
  // In Desktop the entry can be a host worker. Resolve from the running
  // profile's installation before trying the plugin's own dependency tree.
  // Only the host may supply this anchor, never a benchmark or a panel request.
  const anchor = ctx.get?.('profileContext')?.installAnchor
  // The Windows desktop launcher runs Electron in Node mode. Its public
  // dsh.cmd invokes the Desktop CLI inside the archive, not a shell on PATH.
  if (process.env.ELECTRON_RUN_AS_NODE === '1' &&
      /[\\/]app\.asar[\\/]dsh[\\/]node_modules[\\/]@deepseek-ai[\\/]dsh[\\/]package\.json$/i.test(anchor)) {
    return [process.execPath, '--expose-internals', join(dirname(anchor), '..', 'dsh-desktop-host', 'lib', 'cli.js')]
  }
  for (const base of [anchor, import.meta.url]) {
    if (!base) continue
    try {
      return [process.execPath, createRequire(base).resolve('@deepseek-ai/dsh/lib/bin.js')]
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND' && error.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error
    }
  }
  return ['dsh']
}
function number(value, min, max, def) {
  const n = Number(value ?? def)
  requireThat(Number.isSafeInteger(n) && n >= min && n <= max, '数值超出范围')
  return n
}
async function inside(base, path) {
  const part = relative(await realpath(base), await realpath(path))
  requireThat(!isAbsolute(part) && !part.startsWith('..'), '只能使用评测库中的本地文件')
}
async function catalog({ root, dir, library }) {
  const home = join(root, 'studio')
  const data = { benchmarks: [], runs: [], patches: [], archives: [], logs: [], fixtures: [], suites: [] }
  const files = new Map()
  const add = (type, label, path) => {
    const id = digest([type, path]).slice(0, 24)
    data[type].push([id, label])
    files.set(id, { type, path })
  }
  const folders = ['patches', 'benchmarks', 'runs', 'archives', 'logs', 'fixtures', 'exports', 'experiments']
  await mkdir(root, { recursive: true, mode: 0o700 })
  for (const key of ['studio', ...folders.map((k) => join('studio', k))]) {
    const path = join(root, key)
    await mkdir(path, { recursive: true, mode: 0o700 })
    await inside(root, path)
  }
  async function entries(base) {
    try {
      const list = await readdir(base, { withFileTypes: true })
      await inside(root, base)
      return list.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }))
    } catch (e) {
      if (e.code === 'ENOENT') return []
      throw e
    }
  }
  async function scan(base, type, pattern, prefix = '') {
    for (const entry of await entries(base)) {
      if (entry.isFile() && pattern.test(entry.name)) add(type, prefix + entry.name, join(base, entry.name))
    }
  }
  for (const [label, settings] of presets) add('patches', label, settings)
  for (const scope of [library, dir]) {
    for (const type of ['benchmarks', 'runs', 'suites'])
      await scan(join(scope, type), type, /\.json$/i, scope === library ? '@' : '会话 · ')
  }
  for (const key of ['benchmarks', 'patches', 'logs', 'fixtures', 'runs']) {
    await scan(
      join(home, key),
      key,
      key === 'logs'
        ? /\.jsonl$/i
        : ['patches', 'benchmarks'].includes(key)
          ? /\.(json|ya?ml)$/i
          : /\.json$/i,
    )
  }
  async function archive(base, label) {
    const items = await entries(base)
    if (!items.some((e) => e.isFile() && e.name === 'comparison.json')) return
    add('archives', label, base)
    for (const e of items)
      if (e.isFile() && /^[ab]\.json$/.test(e.name)) add('runs', label + ' / ' + e.name, join(base, e.name))
  }
  for (const area of ['archives', 'experiments']) {
    const base = join(home, area)
    for (const entry of await entries(base))
      if (entry.isDirectory()) await archive(join(base, entry.name), entry.name)
  }
  const runs = join(root, 'runs')
  for (const group of await entries(runs))
    if (group.isDirectory()) {
      for (const e of await entries(join(runs, group.name)))
        if (e.isDirectory()) await archive(join(runs, group.name, e.name), group.name + ' / ' + e.name)
    }
  // Keep explicit baseline / candidate labels in comparison order.
  const role = (label) => (/基准|基线|baseline/i.test(label) ? -1 : /候选|candidate/i.test(label) ? 1 : 0)
  data.runs.sort((a, b) => role(a[1]) - role(b[1]))
  function pick(type, id) {
    const entry = files.get(id)
    requireThat(entry?.type === type, '请选择有效的本地文件，目录有变化时请刷新')
    return entry.path
  }
  return { data, home, pick }
}

export async function studio(env, input) {
  const { root, sessionId, ctx, signal } = env
  const { kind } = input
  if (kind === 'agent') {
    const { agentCenter } = await import('./agent-trials.js')
    return agentCenter(env, input, await catalog(env), launcher(env))
  }
  if (kind === 'lab') {
    const { lab } = await import('./lab.js')
    return lab(env, input, await catalog(env), launcher(env))
  }
  requireThat(operations.includes(kind), '未知评测工具')
  const { home, data, pick } = await catalog(env)
  if (kind === 'catalog') {
    const { preference } = await import('./lab.js')
    const preferred = (await preference(home)).current
    if (preferred) data.patches.sort((a, b) => Number(b[0] === preferred.id) - Number(a[0] === preferred.id))
    return { ...data, home, api: !!process.env.REGRESSION_API_URL }
  }
  const name = input.name ?? 'main'
  requireThat(typeof name === 'string', '档案名无效')
  recordPath(root, 'profiles', name)
  const requestKey = JSON.stringify([resolve(root), sessionId])
  const token = input.token
  const action = { ...input }
  delete action.token
  const stamp = []
  const path = (type, key) => pick(type, input[key])
  const id = new Date().toISOString().replace(/[^0-9]/g, '') + '-' + randomUUID().slice(0, 6)
  const out = (ext) => join(home, 'exports', kind + '-' + id + '.' + ext)
  const runFile = join(home, 'runs', kind + '-' + id + '.json')
  const benchmark = () => path('benchmarks', 'benchmark')
  const run = () => path('runs', 'run')
  const pair = () => {
    const baselinePath = path('runs', 'base'),
      candidatePath = run()
    requireThat(baselinePath !== candidatePath, '请选择两份不同的报告')
    return { baselinePath, candidatePath }
  }
  if (kind === 'archive') {
    let dir
    if (input.comparison) {
      requireThat(
        typeof input.comparison === 'string' && input.comparison.length <= 1000000,
        '请选择 1 MB 以内的 comparison.json',
      )
      const report = JSON.parse(input.comparison)
      requireThat(
        report.selection && report.createdAt && Array.isArray(report.cases),
        '请选择完整的 comparison.json，旧格式请使用本地目录',
      )
      dir = join(home, 'archives', 'import-' + id)
      await save(join(dir, 'comparison.json'), report)
    } else dir = path('archives', 'archive')
    await profileCommand(root, ['import', name, dir], {})
    return { code: 0, text: '已导入历史对照，不会执行报告中的配置。', profile: name }
  }
  if (kind === 'regressionGate') {
    const { baselinePath, candidatePath } = pair()
    const { transitions } = compare(await readJson(baselinePath), await readJson(candidatePath))
    const count = (type) => transitions.filter((t) => t.change === type).length
    const code = count('inconclusive') ? 2 : count('drop') ? 1 : 0
    return { code, text: '退化 ' + count('drop') + ' 项 · 无法判断 ' + count('inconclusive') + ' 项' }
  }
  const launch = launcher(env)
  let text = '',
    errors = ''
  const io = {
    stdout: {
      write: (s) => {
        text += s
      },
    },
    stderr: {
      write: (s) => {
        errors += s
      },
    },
  }
  const trials = number(input.trials, 1, 100, 1)
  const seed = number(input.seed, -2147483648, 2147483647, 42)
  const values = { kind, json: input.json === true }
  let cost = ''
  const fingerprint = async (file) => stamp.push(digest(await readText(file)))
  const suite = () => path('suites', 'suite')
  if (kind === 'ab') {
    const a = path('patches', 'a'),
      b = path('patches', 'b')
    requireThat(a !== b, '基线与候选配置不能相同')
    const materialize = async (item, key) => {
      if (!Array.isArray(item)) return item
      const target = out(key + '.yml')
      await save(target, item)
      return target
    }
    Object.assign(values, {
      a: await materialize(a, 'a'),
      b: await materialize(b, 'b'),
      benchmarkPath: benchmark(),
      dsh: launch.map((s) => JSON.stringify(s)).join(' '),
      trials,
      seed,
      affected: input.affected === true,
      diagnose: input.diagnose === true,
      confirmTrials: number(input.confirmTrials, 0, 10, 0),
      gate: input.gate === true,
      track: name,
      daily: number(input.daily, 1, 1000000, 80),
      out: join(home, 'experiments', id),
    })
    const { executeAb } = await import('#eval-ab')
    const plan = join(home, 'exports', 'plan-' + id)
    await executeAb({ ...values, plan: true, out: plan }, io)
    const selection = await readJson(join(plan, 'selection.json'))
    stamp.push(selection)
    requireThat(selection.runs + selection.maxExtraRuns <= values.daily, '执行上限不足。' + text)
    const label = (type, key) => data[type].find((row) => row[0] === input[key])[1]
    cost =
      label('benchmarks', 'benchmark') +
      ' · ' +
      label('patches', 'a') +
      ' → ' +
      label('patches', 'b') +
      '。' +
      text.trim() +
      '。将登记档案 ' +
      name +
      '，每日最多 ' +
      values.daily +
      ' 次。'
    text = ''
  } else if (kind === 'tick') {
    const profile = JSON.parse(await profileCommand(root, ['show', name], {}))
    requireThat(profile.canRun && profile.name === name, '请先登记可复测的档案')
    stamp.push(profile.revision)
    cost = '按档案策略检查是否到期，最多 ' + profile.maximum + ' 次执行。'
  } else if (kind === 'fixture' || kind === 'api') {
    await fingerprint(suite())
    cost = '每例 ' + trials + ' 次，按已配置的 API 地址发送任务。'
  } else if (kind === 'import') {
    requireThat(['codex', 'claude-code'].includes(input.format), '请选择日志格式')
    Object.assign(values, {
      format: input.format,
      path: path('logs', 'log'),
      caseId: 'imported',
      outPath: runFile,
    })
  } else if (kind === 'rejudge') {
    const runPath = run()
    await fingerprint(runPath)
    Object.assign(values, { runPath, outPath: runFile, onlyMissing: input.onlyMissing === true })
    if (input.judge) {
      requireThat(
        !values.onlyMissing && typeof input.judge === 'string' && /^[^/\s]+\/\S+$/.test(input.judge),
        '指定裁判时请填写 提供方/模型，并取消仅补缺失',
      )
      const [provider, ...parts] = input.judge.split('/')
      values.judge = {
        provider,
        model: parts.join('/'),
        maxScore: number(input.maxScore, 1, 1000, 10),
        rubric: input.rubric || '',
      }
    }
    cost = '将把原始任务与轨迹发给裁判模型，最多重判 ' + (await readJson(runPath)).cases.length + ' 轮。'
  } else if (kind === 'run' || kind === 'reproduce') {
    const benchmarkPath = benchmark()
    const bench = await loadBenchmark(benchmarkPath)
    requireThat(
      bench.profile === 'headless' &&
        JSON.stringify(bench.command) === '["dsh"]' &&
        bench.cases.every(
          (c) =>
            !c.expected?.check &&
            !c.expected?.checkShell &&
            !c.expected?.checkArgv &&
            !/^\s*-/.test(c.prompt),
        ),
      '面板只运行标准 headless 配置，不执行自定义命令或脚本检查',
    )
    stamp.push(bench.sourceSha256)
    Object.assign(values, { benchmarkPath, outPath: runFile, quiet: true })
    let times = trials
    if (kind === 'run')
      Object.assign(values, {
        trials,
        seed,
        concurrency: number(input.concurrency, 1, 16, 1),
        dshCommand: launch,
      })
    else {
      values.runPath = run()
      await fingerprint(values.runPath)
      const overrides = (await readJson(values.runPath)).benchmarkOverrides || {}
      requireThat(
        (!overrides.dshCommand || digest(overrides.dshCommand) === digest(launch)) &&
          (!overrides.profile || overrides.profile === 'headless'),
        '报告含非当前启动器或非标准配置，无法在面板复现',
      )
      times = number(overrides.trials, 1, 10000, bench.trials)
    }
    cost = '共 ' + bench.cases.length * times + ' 次执行 · ' + bench.model + '，将运行所选 Benchmark。'
  } else if (kind === 'validate' || kind === 'provenance') {
    values.benchmarkPath = benchmark()
    if (kind === 'provenance') values.runPath = run()
  } else if (kind === 'leaderboard' || kind === 'dashboard') {
    requireThat(
      Array.isArray(input.runs) && input.runs.length > 0 && input.runs.length <= 100,
      '请勾选 1 至 100 份报告',
    )
    values.runPaths = input.runs.map((n) => pick('runs', n))
    values.metric = input.strict ? 'strictPassAt1' : 'taskSuccess'
    if (kind === 'dashboard') values.outPath = out('html')
  } else if (kind === 'gate' || kind === 'segments' || kind === 'compare') {
    const { baselinePath, candidatePath } = pair()
    if (kind === 'compare') Object.assign(values, { runPathA: baselinePath, runPathB: candidatePath })
    else Object.assign(values, { baselinePath, candidatePath })
    if (kind === 'gate') {
      Object.assign(values, {
        json: true,
        maxDrop: 0,
        allowIncomplete: input.allowIncomplete === true,
        requireSignificance: input.significant === true,
      })
      for (const k of [
        'maxDrop',
        'maxSegmentDrop',
        'maxCostIncrease',
        'maxLatencyIncrease',
        'maxHallucinationIncrease',
      ]) {
        if (input[k] !== undefined && input[k] !== '') {
          const percent = Number(input[k])
          requireThat(percent >= 0 && percent <= 100, '百分比超出范围')
          values[k] = percent / 100
        }
      }
    }
  } else Object.assign(values, { runPath: run(), brief: input.brief === true })
  if (paid.includes(kind)) {
    const signature = digest([action, stamp, launch])
    if (!token) {
      const nonce = randomUUID()
      for (const [key, pending] of confirmations) if (pending.expires <= Date.now()) confirmations.delete(key)
      confirmations.set(requestKey, { nonce, signature, expires: Date.now() + 300000 })
      return { token: nonce, text: cost }
    }
    const prior = confirmations.get(requestKey)
    confirmations.delete(requestKey)
    requireThat(
      prior?.nonce === token && prior.signature === signature && prior.expires > Date.now(),
      '预览已过期或输入已变化，请重新核对',
    )
    requireThat(!reserved.has(requestKey), '本会话已有实验运行中')
    reserved.add(requestKey)
  }
  try {
    if (kind === 'tick') {
      const status = {}
      await profileCommand(root, ['tick', name], status)
      return { code: status.code, profile: name, text: '策略检查完成，未到期或已暂停时不会执行。' }
    }
    if (kind === 'fixture' || kind === 'api') {
      const backend =
        kind === 'api'
          ? apiBackend(input.model)
          : fixtureBackend('local', await readJson(path('fixtures', 'fixture')))
      const report = await runSuite(await readJson(suite()), backend, trials, signal)
      await save(runFile, report)
      return { code: overview(report).errors ? 2 : 0, text: showRun(report), file: runFile }
    }
    if (kind === 'ab') {
      const code = await track(values, io, root)
      return { code, text: text.trim(), profile: name, file: join(values.out, 'index.html') }
    }
    const { executeEval, resolveJudgeChat } = await import('#eval-core')
    const code = await executeEval(values, io, { judgeChat: ctx.get && resolveJudgeChat(ctx) })
    if (errors && !text) throw Error(redact(errors).slice(0, 1200))
    let file = values.outPath
    if (!file) {
      file = out(kind === 'export' ? 'csv' : values.json ? 'json' : 'md')
      await saveText(file, text)
    }
    const result = {
      code,
      file,
      text: redact(text + '\n' + errors)
        .trim()
        .slice(0, 6000),
    }
    if (kind === 'gate') result.gate = JSON.parse(text)
    return result
  } finally {
    if (paid.includes(kind)) reserved.delete(requestKey)
  }
}
