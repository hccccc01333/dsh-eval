import { reliability } from './confidence.js'
import { mkdir, readFile, rename } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { defaultHome, digest, labels, readJson, recordPath, redact, requireThat, save } from './common.js'

export const profileHelp = [
  '  profile [show [档案名]]    查看档案和历史趋势（JSON）',
  '  profile import 档案名 旧AB目录    只读收录历史对照',
  '  profile set 档案名 manual|change|interval 分钟 每日执行上限',
  '  profile pause|resume|tick|rerun 档案名',
  '  profile watch    前台持续检测，Ctrl+C 停止',
  '  在 ab 命令后加 --track 档案名 --daily 80 登记可信配置，默认手动复测。',
]
const quiet = { stdout: { write() {} }, stderr: { write() {} } }
const day = () => new Date().toISOString().slice(0, 10)
const names = (root) => labels(root, 'profiles')
const pathFor = (root, name) => recordPath(root, 'profiles', name)
const patchHash = async (path) =>
  createHash('sha256')
    .update(await readFile(path))
    .digest('hex')
const active = new Set()
const clean = (s) => redact(s).slice(0, 160)
const valid = (n, max) => Number.isSafeInteger(n) && n >= 1 && n <= max
const limit = (n) => requireThat(valid(n, 1000000), '每日上限须为 1 至 1000000 次执行')
const missing = (e, value) => {
  if (e.code !== 'ENOENT') throw e
  return value
}
const running = async (file) => {
  const lock = await readJson(file + '.busy').catch((e) => missing(e, null))
  if (!lock) return false
  try {
    process.kill(lock.pid, 0)
    return true
  } catch (e) {
    return e.code !== 'ESRCH'
  }
}
async function state(file) {
  const s = await readJson(file).catch((e) =>
    missing(e, {
      version: 1,
      records: [],
      policy: { mode: 'manual', minutes: 60, daily: 100, paused: false },
    }),
  )
  requireThat(s.version === 1, '无法识别档案版本')
  if (s.day !== day()) {
    s.day = day()
    s.used = 0
  }
  return s
}
// A shared, exclusive claim covers authorization, reservation and commit, including
// concurrent CLI / web hosts. Keep the claim as an audit receipt when finished.
async function update(root, name, callback) {
  const file = pathFor(root, name)
  await mkdir(join(root, 'profiles', 'receipts'), { recursive: true, mode: 0o700 })
  const archive = () => join(root, 'profiles', 'receipts', randomUUID() + '.json')
  const lock = file + '.busy'
  requireThat(!active.has(file), '该档案正在执行')
  active.add(file)
  try {
    const owner = { pid: process.pid, at: Date.now(), name }
    const claim = () => save(lock, owner)
    try {
      await claim()
    } catch (e) {
      if (await running(file)) throw Error('该档案正在执行')
      // A dead process can leave a reservation. Never refund it on recovery.
      await rename(lock, archive())
      await claim()
    }
    try {
      const s = await state(file)
      async function commit() {
        const temp = file + '.' + randomUUID() + '.tmp'
        await save(temp, s)
        await rename(temp, file)
      }
      return await callback(s, commit)
    } finally {
      await rename(lock, archive())
    }
  } finally {
    active.delete(file)
  }
}
const hashPattern = /^[0-9a-f]{64}$/
const status = (a, b) =>
  a === null || b === null ? 'error' : a > b ? 'regressed' : a < b ? 'improved' : 'stable'
const rowName = {
  'no-write': '只读约束',
  'no-shell': '命令约束',
  'no-tools': '工具约束',
  json: 'JSON 格式',
  unchanged: '文件保护',
  exact: '精确回复',
  contains: '内容完整性',
  excludes: '内容排除',
  'file-equals': '文件编辑',
}
const score = (entries, trials) => {
  requireThat(
    Array.isArray(entries) &&
      entries.length === trials &&
      entries.every((e, i) => e.trial === i + 1 && [true, false, null].includes(e.pass)),
    '对照轮次不完整',
  )
  return entries.some((e) => e.pass === null) ? null : entries.filter((e) => e.pass).length
}
function aggregate(rows, trials) {
  const usable = rows.filter((c) => c.status !== 'error')
  const total = usable.length * trials
  const rate = (k) => (total ? Math.round((usable.reduce((n, c) => n + c[k], 0) * 1000) / total) / 10 : null)
  const count = (k) => rows.filter((c) => c.status === k).length
  return {
    a: rate('a'),
    b: rate('b'),
    total,
    regressed: count('regressed'),
    improved: count('improved'),
    errors: count('error'),
  }
}
function caseAbilities(c) {
  return [
    ...new Set(
      c.abilities ? c.abilities.map((v) => clean(Object.hasOwn(rowName, v) ? rowName[v] : v)) : [clean(c.id)],
    ),
  ]
}
async function snapshot(dir, source) {
  const data = await readJson(join(dir, 'comparison.json'))
  const { benchmarkSha256, seed, trials, cases, diagnosis, selection } = data
  requireThat(
    hashPattern.test(benchmarkSha256) &&
      [data.a, data.b].every((p, i) => hashPattern.test(p.sha256) && selection.patches[i] === p.sha256) &&
      valid(trials, 1000000) &&
      Number.isSafeInteger(seed) &&
      cases.length > 0 &&
      new Set(cases.map((c) => c.id)).size === cases.length &&
      selection.benchmarkSha256 === benchmarkSha256 &&
      selection.trials === trials &&
      selection.seed === seed &&
      digest(selection.cases.filter((c) => c.selected).map((c) => c.id)) === digest(cases.map((c) => c.id)) &&
      Array.isArray(diagnosis),
    '需要完整的 DSH Eval A/B 报告',
  )
  const rows = cases.map((c) => {
    const a = score(c.a, trials),
      b = score(c.b, trials)
    requireThat(status(a, b) === c.status && typeof c.id === 'string', '对照结果不一致')
    if (c.recheck) {
      requireThat(
        valid(selection.confirmTrials, 10) && c.recheck.seed === seed + trials,
        '复测轮次或种子不匹配',
      )
      score(c.recheck.a, selection.confirmTrials)
      score(c.recheck.b, selection.confirmTrials)
    }
    const abilities = caseAbilities(c)
    return { id: clean(c.id), a, b, status: c.status, abilities }
  })
  const skills = [...new Set(rows.flatMap((c) => c.abilities))].map((name) => ({
    name,
    ...aggregate(
      rows.filter((c) => c.abilities.includes(name)),
      trials,
    ),
  }))
  const at = data.createdAt ?? (await readJson(join(dir, 'b.json'))).createdAt
  requireThat(Number.isSafeInteger(at) && at > 0, '报告缺少时间')
  const group = digest([benchmarkSha256, seed, trials, data.a.sha256, cases.map((c) => [c.id, c.abilities])])
  return {
    dir,
    id: digest(data),
    source,
    at,
    group,
    seed,
    trials,
    selected: rows.length,
    totalCases: selection.total,
    ...aggregate(rows, trials),
    skills,
    probeError: !!data.probeError,
    model: clean(data.model || '历史报告'),
    candidate: data.b.sha256,
    baseline: data.a.sha256,
    benchmarkSha256,
  }
}
function add(s, item) {
  if (!s.records.some((r) => r.id === item.id)) s.records.push(item)
  s.records.sort((a, b) => a.at - b.at)
}
async function details(item) {
  const data = await readJson(join(item.dir, 'comparison.json'))
  requireThat(digest(data) === item.id, '原始报告已变化')
  const cases = data.cases.map((c) => ({
    id: clean(c.id),
    abilities: caseAbilities(c),
    baseTrials: c.a.slice(0, 6).map((t) => t.pass),
    candidateTrials: c.b.slice(0, 6).map((t) => t.pass),
    status: c.status,
    a: score(c.a, item.trials),
    b: score(c.b, item.trials),
    notes: data.diagnosis
      .filter((d) => d.caseId === c.id)
      .map((d) => ({
        factor: clean(d.factor),
        status: d.status,
        reason: clean(d.reason),
        control: d.control ? score(d.control, item.trials) : undefined,
        probe: d.probe ? score(d.probe, item.trials) : undefined,
      })),
  }))
  return {
    cases,
    reliability: reliability(data.cases),
    path: join(item.dir, 'index.html'),
    changes: data.configuration.filter((c) => c.kind !== 'unknown').map((c) => clean(c.name)),
  }
}

async function execute(root, name, source, io = quiet, registration, revision) {
  return update(root, name, async (s, commit) => {
    const initial = !!registration
    const recipe = registration || s.recipe
    requireThat(recipe, '只读档案，请先通过 ab --track 登记可信配置')
    const auto = source === 'auto'
    const policy = s.policy
    if (auto) {
      if (policy.paused || policy.mode === 'manual' || Date.now() - s.lastAt < policy.minutes * 60000) return
      source = policy.mode
    }
    if (initial && registration.daily !== undefined) {
      limit(registration.daily)
      policy.daily = registration.daily
    }
    if (revision) requireThat(revision === digest(s), '档案已更新，请刷新再试')
    const out = initial ? resolve(recipe.out) : join(root, 'runs', name, randomUUID())
    if (!initial) await mkdir(join(root, 'runs', name), { recursive: true, mode: 0o700 })
    const { executeAb } = await import('#eval-ab')
    let reserved = 0
    let started = false
    try {
      if (auto && source === 'change' && s.patch === (await patchHash(recipe.b))) return
      const code = await executeAb({ ...recipe, out }, io, async (plan) => {
        const [a, b] = plan.patches
        if (!initial) {
          requireThat(
            plan.benchmarkSha256 === s.benchmark && a === s.base,
            '测试集或基线已变化，请用 ab --track 重新登记',
          )
          requireThat(
            b === s.patch || (auto && source === 'change'),
            '候选配置已变化，请用 ab --track 确认，或等待变更检测',
          )
        }
        const max = plan.runs + plan.maxExtraRuns
        requireThat(!revision || max <= s.maximum, '复测规模已改变，请重新登记')
        limit(policy.daily)
        requireThat(valid(max, policy.daily - s.used), '今日剩余额度不足，最多需 ' + max + ' 次执行')
        s.used += max
        reserved = max
        s.lastAt = Date.now()
        s.message = '执行中，已预留 ' + max + ' 次'
        await commit()
        started = true
      })
      const item = await snapshot(out, source)
      const report = await readJson(join(out, 'comparison.json'))
      requireThat(valid(report.executed, reserved), '无法核对执行次数')
      s.used -= reserved - report.executed
      add(s, item)
      s.recipe = {
        kind: 'ab',
        benchmarkPath: resolve(recipe.benchmarkPath),
        a: resolve(recipe.a),
        b: resolve(recipe.b),
        seed: item.seed,
        trials: item.trials,
        dsh: recipe.dsh,
        affected: recipe.affected,
        diagnose: recipe.diagnose,
        confirmTrials: recipe.confirmTrials,
      }
      s.patch = item.candidate
      s.base = item.baseline
      s.benchmark = item.benchmarkSha256
      s.maximum = reserved
      s.lastAt = Date.now()
      s.message =
        (code === 2 ? '存在执行错误' : '已完成') +
        ' · ' +
        report.executed +
        ' 次执行 · 退化 ' +
        item.regressed +
        ' 项'
      await commit()
      return code
    } catch (e) {
      if (started || auto || !initial) {
        s.message = '未完成 · ' + clean(e.message)
        s.lastAt = Date.now()
        await commit()
      }
      throw e
    }
  })
}
export function track(options, io, root = defaultHome()) {
  return execute(root, options.track, 'cli', io, options)
}
async function view(root, name, id) {
  const list = await names(root)
  if (!list.length) return { names: [] }
  name ||= list[0]
  requireThat(list.includes(name), '未找到档案')
  const file = pathFor(root, name)
  const s = await state(file)
  const busy = active.has(file) || (await running(file))
  const item = id ? s.records.find((r) => r.id === id) : s.records.at(-1)
  requireThat(!id || item, '记录不存在')
  const records = s.records.map(({ dir, ...row }) => row)
  const series = records.filter((r) => r.group === item.group && !r.errors)
  const stats = (name) => {
    const points = series.map((r) => (name ? r.skills.find((k) => k.name === name) : r)).map((p) => p.b)
    const last = points.at(-1)
    return {
      count: points.length,
      min: points.length ? Math.min(...points) : null,
      max: points.length ? Math.max(...points) : null,
      delta: points.length > 1 ? Math.round((last - points.at(-2)) * 10) / 10 : null,
    }
  }
  return {
    names: list,
    name,
    revision: digest(s),
    records,
    current: item?.id,
    stats: stats(),
    abilities: item?.skills.map((k) => ({ name: k.name, ...stats(k.name) })),
    detail: item
      ? await details(item).catch(() => ({ problem: '原始报告已移动或变更，请核对归档目录', path: item.dir }))
      : undefined,
    policy: s.policy,
    used: s.used,
    maximum: s.maximum,
    busy,
    canRun: !!s.recipe,
    confirmTrials: s.recipe?.confirmTrials ?? 0,
    lastAt: s.lastAt,
    message: !busy && s.message?.startsWith('执行中') ? '上次执行中断，已保留预扣额度' : s.message,
  }
}
async function configure(root, [op, name, mode, minutes, daily, ...extra], revision) {
  return update(root, name, async (s, commit) => {
    requireThat(s.recipe, '只读档案，无法配置检测')
    if (revision) requireThat(revision === digest(s), '档案已更新，请刷新再试')
    requireThat(!extra.length, '参数过多')
    if (op === 'set') {
      requireThat(
        ['manual', 'change', 'interval'].includes(mode) && valid(Number(minutes), 43200),
        '请选择触发方式，间隔 1 至 43200 分钟',
      )
      limit(Number(daily))
      s.policy = { ...s.policy, mode, minutes: Number(minutes), daily: Number(daily) }
    } else {
      requireThat(['pause', 'resume'].includes(op) && !mode, '未知检测操作')
      s.policy.paused = op === 'pause'
    }
    await commit()
  })
}
async function tick(root, name, scheduled = false) {
  const file = pathFor(root, name)
  const s = await state(file)
  if (!s.recipe || active.has(file) || (await running(file))) return
  if (scheduled) {
    if (s.policy.paused || s.policy.mode === 'manual' || Date.now() - s.lastAt < s.policy.minutes * 60000)
      return
    if (s.policy.mode === 'change' && s.patch === (await patchHash(s.recipe.b).catch(() => null))) return
  }
  return execute(root, name, 'auto')
}
export function startMonitor(root, onError = console.warn, foreground = false) {
  let checking = false,
    closed = false
  async function poll() {
    if (checking) return
    checking = true
    try {
      for (const name of await names(root)) {
        if (closed) break
        await tick(root, name, true).catch((e) => onError('DSH Eval · ' + name + ' · ' + clean(e.message)))
      }
    } catch (e) {
      onError(clean(e.message))
    } finally {
      checking = false
    }
  }
  const timer = setInterval(poll, 30000)
  if (!foreground) timer.unref()
  void poll()
  return () => {
    closed = true
    clearInterval(timer)
  }
}
export async function profileCommand(root, args, status) {
  const [op = 'show', name, arg] = args
  switch (op) {
    case 'watch': {
      requireThat(!name, 'watch 不接受其他参数')
      const stop = startMonitor(root, console.warn, true)
      await new Promise((done) => {
        process.once('SIGINT', () => {
          stop()
          done()
        })
      })
      return '已停止检测'
    }
    case 'import':
      requireThat(args.length === 3, '请指定档案名和 A/B 报告目录')
      await update(root, name, async (s, commit) => {
        add(s, await snapshot(resolve(arg), 'import'))
        await commit()
      })
      break
    case 'rerun':
    case 'tick':
      requireThat(args.length === 2 && (await names(root)).includes(name), '请指定已登记的档案')
      status.code = (await (op === 'tick' ? tick(root, name) : execute(root, name, 'manual'))) ?? 0
      break
    case 'show':
      break
    default:
      await configure(root, args)
  }
  return JSON.stringify(await view(root, name, op === 'show' ? arg : undefined), null, 2)
}

// Only local registrations may supply paths, patches or the launcher. The Web
// client can refer to a known profile, never submit executable configuration.
export async function panelCommand(root, args) {
  const [op = 'show', name, token, ...rest] = args
  if (op === 'show') return JSON.stringify(await view(root, name, token))
  requireThat(hashPattern.test(token) && (await names(root)).includes(name), '请刷新档案')
  if (op === 'rerun') {
    requireThat(!rest.length, '复测不接受额外参数')
    const job = execute(root, name, 'manual', quiet, undefined, token)
    // The RPC only waits for quick validation failures. Longer jobs write
    // durable progress, including errors, which survives closing the dialog.
    await Promise.race([job, new Promise((done) => setTimeout(done, 300))])
  } else await configure(root, [op, name, ...rest], token)
  return JSON.stringify(await view(root, name))
}
