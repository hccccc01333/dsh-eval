import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { labels, save, recordPath, readJson, readText, redact, digest, requireThat } from './common.js'
import { loadBenchmark } from '#eval-benchmark'
import { executeAb } from '#eval-ab'
import { verifyArtifact } from './verify.js'
import { blind } from './blind.js'
import { analyse, capture, intent, nodes } from './lab-stats.js'
import { approvedNodes } from './history.js'
import { compare } from './engine.js'
import { reliability } from './confidence.js'
import { load, JSON_SCHEMA } from 'js-yaml'

const plans = new Map(),
  busy = new Set()
const hashID = () => Date.now() + '-' + randomUUID().slice(0, 8)
const choice = (list, k) => list.find(([id]) => id === k)[1]
const positive = (v, max) => {
  const n = Number(v)
  requireThat(Number.isSafeInteger(n) && n >= 1 && n <= max, '执行次数超出范围')
  return n
}
const fixed = (patch) => (Array.isArray(patch) ? JSON.stringify(patch) : readText(patch))
const get = (base, kind, key) => readJson(recordPath(base, kind, key))
const put = (base, kind, key, value) => save(recordPath(base, kind, key), value)
export async function preference(home) {
  const keys = await labels(home, 'preference')
  return keys.length ? get(home, 'preference', keys.at(-1)) : { current: null, previous: null }
}
export async function studyPatch({ data, pick }, id) {
  const path = pick('patches', id),
    text = await fixed(path)
  return { id, name: choice(data.patches, id), text, stamp: digest(text) }
}
async function variants(input, lib, hint, selected) {
  const { data } = lib
  const getPatch = (id) => studyPatch(lib, id)
  const base = await getPatch(input.base || selected.current?.id || data.patches[0][0])
  if (base.id === selected.current?.id)
    requireThat(base.stamp === selected.current.stamp, '已应用配置发生变化，请重新选择基线')
  if (input.models) {
    const models = [...new Set(input.models.split(/[\s,，]+/).filter(Boolean))]
    requireThat(
      models.length >= 2 && models.length <= 4 && models.every((s) => /^[\w.-]+\/[\w./:-]+$/.test(s)),
      '模型对比需要 2 至 4 个不同的 提供方/模型',
    )
    return models.map((name) => {
      const [provider, ...model] = name.split('/')
      const text = JSON.stringify([
        { id: 'agent-default-model', config: { provider, model: model.join('/') } },
      ])
      return { id: 'model-' + digest(text).slice(0, 12), name, text, stamp: digest(text), route: name }
    })
  }
  const auto = hint.scene === 'optimize' ? [1, 2, 3] : hint.scene === 'model' ? [] : [hint.preset]
  const ids = input.ids?.length
    ? input.ids
    : auto.map((i) => data.patches[i][0]).filter((id) => id !== base.id)
  requireThat(ids.length, '请指定模型或选择候选配置')
  requireThat(
    ids.length <= 4 && !ids.includes(base.id) && new Set(ids).size === ids.length,
    '请选择与基线不同的候选配置，最多四个',
  )
  const candidates = await Promise.all(ids.map(getPatch))
  if (input.combine) {
    requireThat(candidates.length === 2, '组合排查需要两个独立开关')
    const entries = candidates.map((c) => load(c.text, { schema: JSON_SCHEMA }))
    const valid = (x) =>
      Array.isArray(x) &&
      x.length === 1 &&
      typeof x[0].id === 'string' &&
      typeof x[0].disabled === 'boolean' &&
      Object.keys(x[0]).length === 2
    requireThat(
      base.text === '[]' && entries.every(valid) && entries[0][0].id !== entries[1][0].id,
      '请使用默认基线与两个不同的单插件开关',
    )
    const text = JSON.stringify(entries.flat())
    candidates.push({
      id: 'joint-' + digest(text).slice(0, 12),
      name: '组合配置',
      text,
      stamp: digest(text),
      joint: true,
    })
  }
  return [base, ...candidates]
}
export async function material(env, input, lib, hint) {
  if (input.source === 'node') {
    const events = input.archive
      ? await approvedNodes(env.library, input.archive, input.node)
      : nodes(env.snapshot())
    const n = events.find((row) => row.key === input.node)
    requireThat(n, '节点不存在或尚未审核')
    const prompt =
      (input.context && n.context ? '以下为历史对话摘要，仅作背景：\n' + n.context + '\n本轮任务：\n' : '') +
      n.prompt
    const checks = input.contains ? [{ kind: 'contains', value: input.contains }] : n.checks
    requireThat(checks.length, '此节点没有可验证规则，请填入预期关键词')
    return {
      cases: [{ id: 'replay-' + n.key, prompt, expected: { behavior: { checks, files: n.files } } }],
      origin: {
        seq: n.seq,
        answer: n.answer,
        tools: n.tools,
        context: !!(input.context && n.context),
        files: Object.keys(n.files),
      },
    }
  }
  if (input.source === 'history') {
    const approved = await approvedNodes(env.library, input.archive)
    return {
      cases: approved.map((n) => ({
        id: n.key,
        prompt: n.prompt,
        expected: { behavior: { checks: n.checks, files: n.files } },
      })),
    }
  }
  const path = lib.pick('benchmarks', input.benchmark)
  const raw = load(await readText(path), { schema: JSON_SCHEMA })
  requireThat(
    raw.cases?.every(
      (c) =>
        c.expected?.behavior &&
        !c.workspace &&
        !c.expected.check &&
        !c.expected.checkShell &&
        !c.expected.checkArgv,
    ) &&
      !raw.replay &&
      !raw.judge &&
      !raw.command,
    '仅接受行为测试集，不能包含外部工作区、脚本、裁判或启动器',
  )
  return { cases: raw.cases, pricing: raw.pricing, model: raw.model }
}
async function prepare(env, input, lib, launch) {
  const hint = intent(input.goal)
  const selected = await preference(lib.home)
  const arms = await variants(input, lib, hint, selected)
  const mat = await material(env, input, lib, hint)
  const candidates = mat.cases.filter(
    (c) => !input.match || !hint.domain || hint.domain.test([c.prompt, ...(c.tags || [])].join(' ')),
  )
  requireThat(candidates.length, '没有匹配的用例，请切换来源或关闭领域筛选')
  const trials = positive(input.trials, 10),
    budget = positive(input.budget, 1000)
  const perCase = 2 * (arms.length - 1) * trials
  const count = Math.min(100, Math.floor(budget / perCase))
  requireThat(count > 0, '额度不足，至少需要 ' + perCase + ' 次执行')
  // Round-robin across ability tags so a limited budget does not consume only the first category.
  const buckets = new Map()
  for (const c of candidates) {
    const k = c.tags?.find((t) => t.startsWith('ability:')) || c.expected.behavior.checks[0].kind
    if (!buckets.has(k)) buckets.set(k, [])
    buckets.get(k).push(c)
  }
  const cases = []
  while (cases.length < Math.min(count, candidates.length))
    for (const bucket of buckets.values())
      if (bucket.length && cases.length < count) cases.push(bucket.shift())
  requireThat(
    cases.every((c) => typeof c.prompt === 'string' && !/^\s*-/.test(c.prompt) && c.prompt.length <= 6000),
    '任务为空、过长或包含不允许的前缀',
  )
  const bench = {
    name: 'personal-lab',
    model: mat.model || 'current',
    trials,
    seed: 42,
    cases,
    ...(mat.pricing ? { pricing: mat.pricing } : {}),
  }
  const runs = cases.length * perCase,
    priority = input.priority || hint.priority
  requireThat(['fast', 'quality', 'steady', 'cheap'].includes(priority), '请选择优化目标')
  const keys = await labels(lib.home, 'research')
  const prior = keys.length ? await get(lib.home, 'research', keys.at(-1)) : null
  const matched = arms.map((a) => prior?.rows.find((r) => r.stamp === a.stamp && r.ms > 0))
  // Each candidate is paired with a fresh control. Weight that control once per pair.
  const history = matched.every(Boolean) ? matched.slice(1).flatMap((row) => [matched[0], row]) : []
  const estimate = history.length
    ? Math.ceil((runs * history.reduce((sum, r) => sum + r.ms, 0)) / history.length / 1000)
    : null
  const cost =
    history.length && history.every((r) => Number.isFinite(r.meanCost))
      ? Number(((runs * history.reduce((sum, r) => sum + r.meanCost, 0)) / history.length).toFixed(5))
      : null
  const plan = {
    title: hint.title,
    priority,
    runs,
    budget,
    trials,
    selected: cases.length,
    total: candidates.length,
    estimate,
    cost,
    origin: mat.origin,
    arms: arms.map((a) => a.name),
    tasks: cases.map((c) => ({
      id: c.id,
      prompt: c.prompt,
      files: c.expected.behavior.files,
      checks: c.expected.behavior.checks,
    })),
  }
  const signature = digest([bench, arms, launch, plan])
  return { plan, arms, bench, signature }
}
export function evidence(report, raw, meta, arm, bench) {
  const byKey = new Map(raw.cases.map((t) => [JSON.stringify([t.caseId, t.trial]), t]))
  return report.cases.flatMap((c) =>
    c[arm].map((t) => {
      const key = JSON.stringify([c.id, t.trial])
      const metrics = byKey.get(key).metrics
      const record = meta.get(arm + key) || {
        answer: '',
        failures: 0,
        recovered: false,
        skills: [],
        route: '',
      }
      const route = record.route
      const pricing = bench.pricing?.[route] || bench.pricing?.[route.split('/').slice(1).join('/')]
      const usage = metrics?.tokens
      const cost =
        pricing && usage && metrics.totalTokens > 0
          ? (usage.inputTokens * pricing.inputUsdPerMTokens +
              usage.outputTokens * pricing.outputUsdPerMTokens +
              usage.cacheReadTokens * pricing.cacheReadUsdPerMTokens +
              usage.cacheWriteTokens * pricing.cacheWriteUsdPerMTokens) /
            1000000
          : null
      return {
        id: c.id,
        trial: t.trial,
        pass: t.pass,
        tools: t.tools.map(redact),
        diff: t.diff.map(redact),
        ...record,
        ms: metrics?.latencyMs ?? null,
        tokens: metrics?.totalTokens || null,
        context: metrics?.totalTokens ? metrics.contextTokens : null,
        cost,
      }
    }),
  )
}
async function experiment(env, lib, launch, prepared) {
  const { plan, arms, bench } = prepared
  const id = hashID(),
    folder = join(lib.home, 'studies', id)
  const benchmarkPath = await save(join(folder, 'tasks.json'), bench)
  await loadBenchmark(benchmarkPath)
  const patches = []
  for (const [i, arm] of arms.entries()) {
    const { saveText } = await import('./common.js')
    patches.push(await saveText(join(folder, 'arm-' + i + '.yml'), arm.text))
  }
  const groups = [],
    pairs = [],
    baselines = [],
    qualities = []
  const io = { stdout: { write() {} }, stderr: { write() {} } }
  for (let i = 1; i < arms.length; i++) {
    env.signal?.throwIfAborted()
    const meta = new Map()
    const out = join(lib.home, 'experiments', id + '-' + i)
    await executeAb(
      {
        kind: 'ab',
        benchmarkPath,
        a: patches[0],
        b: patches[i],
        out,
        seed: 42,
        trials: plan.trials,
        dsh: launch.map((x) => JSON.stringify(x)).join(' '),
      },
      io,
      undefined,
      (arm, t, trace) => meta.set(arm + JSON.stringify([t.caseId, t.trial]), capture(trace)),
    )
    const report = await readJson(join(out, 'comparison.json'))
    const [a, b] = await Promise.all(
      ['a', 'b'].map(async (side) =>
        evidence(report, await readJson(join(out, side + '.json')), meta, side, bench),
      ),
    )
    if (i === 1) groups.push({ ...arms[0], rows: a })
    groups.push({ ...arms[i], control: a, rows: b })
    baselines.push(digest(a.map((t) => t.pass)))
    const quality = reliability(report.cases)
    qualities.push({
      candidate: arms[i].name,
      verdict: quality.verdict,
      interval: quality.interval,
      losses: quality.losses,
      gains: quality.gains,
      changes: report.configuration
        .filter((r) => r.kind !== 'unknown')
        .map((r) => redact(r.group + ' · ' + r.name)),
    })
    b.forEach((r, k) =>
      pairs.push({
        caseId: r.id,
        trial: r.trial,
        prompt: redact(report.cases[Math.floor(k / plan.trials)].prompt),
        names: [arms[0].name, arms[i].name],
        a: a[k].answer,
        b: r.answer,
        tools: [a[k].tools, r.tools],
        diff: [a[k].diff, r.diff],
      }),
    )
  }
  const analysis = analyse(groups, plan.trials, plan.priority)
  for (const [i, row] of analysis.rows.entries()) {
    row.stamp = arms[i].stamp
    row.verified = !row.errors && (!arms[i].route || groups[i].rows.every((t) => t.route === arms[i].route))
  }
  const drift = new Set(baselines).size > 1
  if (drift) {
    analysis.interaction = null
    analysis.advice.push('基线重复运行结果不一致，暂停推荐和组合判断。')
  }
  if (analysis.rows.some((r) => !r.verified)) {
    analysis.advice.push('存在未验证的配置或路由，已暂停自动推荐。')
  }
  if (drift || analysis.rows.some((r) => !r.verified)) {
    analysis.picks = {}
    analysis.winner = undefined
  }
  const result = {
    ...analysis,
    qualities,
    pairs,
    id,
    at: Date.now(),
    title: plan.title,
    origin: plan.origin,
    runs: plan.runs,
    trials: plan.trials,
  }
  await put(lib.home, 'research', id, result)
  return result
}
async function applyChoice(lib, input) {
  const old = await preference(lib.home)
  requireThat(input.revision === digest(old), '配置已更新，请刷新')
  let current = old.previous
  if (input.op === 'apply') {
    const result = await get(lib.home, 'research', input.study)
    const index = result.rows.findIndex((r) => r.id === input.id)
    const row = result.rows[index]
    requireThat(row?.verified && row.wins && result.trials >= 2, '需有通过记录、至少两轮且没有执行异常')
    current = { id: row.id, name: row.name, stamp: row.stamp }
    if (!lib.data.patches.some(([id]) => id === row.id)) {
      const text = await readText(join(lib.home, 'studies', input.study, 'arm-' + index + '.yml'))
      requireThat(digest(text) === row.stamp, '原始配置已变化')
      const { saveText } = await import('./common.js')
      const path = await saveText(join(lib.home, 'patches', 'verified-' + hashID() + '.yml'), text)
      current.id = digest(['patches', path]).slice(0, 24)
      current.path = path
    }
  } else requireThat(old.current || old.previous, '尚无可回滚配置')
  if (current) {
    const text = await fixed(current.path || lib.pick('patches', current.id))
    requireThat(digest(text) === current.stamp, '配置内容已变化，请重新评测')
  }
  const next = { current, previous: old.current }
  await put(lib.home, 'preference', hashID(), next)
  return { applied: current?.name || '默认配置' }
}
export async function lab(env, input, lib, launch) {
  const { op } = input,
    { home, data } = lib
  const session = digest([env.root, env.sessionId])
  if (op === 'suggest') {
    const { scene, priority, preset, title } = intent(input.goal)
    const matches = data.patches.slice(4).filter(([, label]) => {
      const stem = label.replace(/\.(ya?ml|json)$/i, '').toLowerCase()
      return stem.length >= 2 && String(input.goal).toLowerCase().includes(stem)
    })
    const ids = matches.length
      ? matches.slice(0, 4).map(([id]) => id)
      : (scene === 'optimize' ? [1, 2, 3] : [preset]).map((i) => data.patches[i][0])
    return { scene, priority, title, ids }
  }
  if (op === 'catalog') {
    const pref = await preference(home)
    const recent = (await labels(home, 'research')).reverse()
    return {
      patches: data.patches,
      benchmarks: data.benchmarks,
      reports: data.runs,
      recent,
      current: pref.current?.id,
      previous: !!pref.previous,
      revision: digest(pref),
    }
  }
  if (op === 'verify') return verifyArtifact(home, input, env.config, env.signal)
  if (op === 'nodes') {
    const list = input.archive ? await approvedNodes(env.library, input.archive) : nodes(env.snapshot())
    return list.map((n) => [n.key, '#' + n.seq + ' · ' + n.prompt.slice(0, 62)])
  }
  if (op === 'study') return get(home, 'research', input.study)
  if (op === 'apply' || op === 'rollback') return applyChoice(lib, input)
  if (op === 'answers')
    return (await answerPairs(env, input, lib)).map(({ caseId, trial }) => ({ caseId, trial }))
  async function answerPairs(env, input, lib) {
    if (input.study) return (await get(home, 'research', input.study)).pairs.filter((p) => p.a && p.b)
    const [a, b] = await Promise.all([input.a, input.b].map((id) => readJson(lib.pick('runs', id))))
    compare(a, b)
    return a.cases
      .flatMap((c) =>
        c.results.map((v, i) => ({
          caseId: c.id,
          trial: i + 1,
          prompt: c.topic,
          a: v.answer,
          b: b.cases.find((k) => k.id === c.id).results[i].answer,
          names: [choice(data.runs, input.a), choice(data.runs, input.b)],
        })),
      )
      .filter((p) => p.a && p.b)
  }
  if (op === 'blind') {
    const pair = (await answerPairs(env, input, lib))[input.index]
    requireThat(pair?.a && pair?.b, '本轮缺少可比较回答')
    return blind(home, session, input, pair, env)
  }
  if (op === 'judgePlan' || op === 'judge') return blind(home, session, input, null, env)
  requireThat(['plan', 'run'].includes(op), '未知实验操作')
  const prepared = await prepare(env, input, lib, launch)
  if (op === 'plan') {
    const token = randomUUID()
    for (const [k, v] of plans) if (v.until < Date.now()) plans.delete(k)
    plans.set(session, { token, signature: prepared.signature, until: Date.now() + 300000 })
    return { ...prepared.plan, token }
  }
  const prior = plans.get(session)
  requireThat(
    prior &&
      prior.token === input.token &&
      prior.signature === prepared.signature &&
      prior.until > Date.now(),
    '计划过期或输入已变化，请重新预览',
  )
  requireThat(!busy.has(env.root), '已有配置实验运行中')
  plans.delete(session)
  busy.add(env.root)
  try {
    return await experiment(env, lib, launch, prepared)
  } finally {
    busy.delete(env.root)
  }
}
