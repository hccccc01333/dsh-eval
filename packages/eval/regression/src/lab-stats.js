import { redact, requireThat, digest } from './common.js'
import { turns, extractRules } from './miner.js'

export const scenes = [
  ['skill', 'Skill 体检', /skill|技能|写作|小说|创作/i, 2],
  ['plugin', '插件体检', /插件|plugin|代码|编程|工具|开发/i, 3],
  ['model', '模型对比', /模型|model|deepseek/i, 1],
  ['replay', '历史重放', /历史|重放|回放|当时/i, 1],
  ['optimize', '配置优化', /配置|推荐|优化|成本|速度|稳定/i, 1],
]
export function intent(goal) {
  const words = String(goal)
  const [scene, title, , preset] = scenes.find(([, , re]) => re.test(words)) || scenes[4]
  const priority = /快|延迟|速度|耗时/.test(words)
    ? 'fast'
    : /成本|费用|便宜|性价比/.test(words)
      ? 'cheap'
      : /稳/.test(words)
        ? 'steady'
        : 'quality'
  const domain = [
    /代码|编程|开发|bug|函数|测试|python|js\b/i,
    /小说|文案|写作|创作|人设|故事|情节/,
    /网页|前端|页面|html|浏览器/i,
    /表格|excel|数据|报表/i,
  ].find((r) => r.test(words))
  return { scene, title, preset, priority, domain }
}
export function nodes(events, limit = 100) {
  const list = turns(events)
  return list
    .map((t, i) => {
      const prompt = redact(t.prompt).slice(0, 4000)
      const context = list
        .slice(Math.max(0, i - 3), i)
        .map((x) => '用户：' + redact(x.prompt).slice(0, 240) + '\n助手：' + redact(x.answer).slice(0, 320))
        .join('\n')
      return {
        key: digest([t.seq, context, prompt]).slice(0, 24),
        seq: t.seq,
        prompt,
        context,
        answer: redact(t.answer).slice(0, 1000),
        tools: t.calls.map(redact),
        checks: extractRules(prompt),
        files: {},
      }
    })
    .slice(-limit)
    .reverse()
}
export function capture(trace) {
  let answer = '',
    failures = 0,
    recovered = false,
    route = ''
  const skills = []
  for (const e of trace.events) {
    if (e.type === 'assistant/message') {
      const source = e.data.message.source
      if (source?.provider && source.model) route = source.provider + '/' + source.model
      answer = e.data.message.content
        .filter((t) => t.type === 'text')
        .map((t) => t.text)
        .join('')
    }
    if (e.type === 'request/context') route = e.data.provider + '/' + e.data.model
    if (e.type === 'tool/result') {
      if (e.data.message?.isError || e.data.isError) failures++
      else if (failures) recovered = true
    }
    if (e.type === 'tool/call' && /skill/i.test(e.data.name)) {
      try {
        const args = JSON.parse(e.data.arguments)
        skills.push(redact(args.name || args.skill || e.data.name).slice(0, 100))
      } catch {
        skills.push('未识别 Skill')
      }
    }
  }
  return { answer: redact(answer).slice(0, 2000), failures, recovered, skills, route: redact(route) }
}
const round = (n) => Math.round(n * 100) / 100
export function stats(name, id, rows) {
  const wins = rows.filter((r) => r.pass === true).length,
    n = rows.length
  const sum = (k) => (rows.every((r) => Number.isFinite(r[k])) ? rows.reduce((s, r) => s + r[k], 0) : null)
  const avg = (k) => (sum(k) === null ? null : round(sum(k) / n))
  const cases = [...new Set(rows.map((r) => r.id))]
  const failed = rows.filter((r) => r.failures)
  const mixed = cases.filter(
    (k) => new Set(rows.filter((r) => r.id === k).map((r) => r.pass)).size > 1,
  ).length
  const errors = rows.filter((r) => r.pass === null).length
  const routes = [...new Set(rows.map((r) => r.route).filter(Boolean))]
  const skills = [...new Set(rows.flatMap((r) => r.skills))]
  return {
    name,
    id,
    wins,
    n,
    rate: round((100 * wins) / n),
    errors,
    mixed,
    routes,
    skills,
    allPass: cases.filter((k) => rows.filter((r) => r.id === k).every((r) => r.pass === true)).length,
    tasks: cases.length,
    ms: avg('ms'),
    tokens: avg('tokens'),
    context: avg('context'),
    meanCost: sum('cost') === null ? null : sum('cost') / n,
    cost: sum('cost') === null || !wins ? null : sum('cost') / wins,
    calls: round(rows.reduce((s, r) => s + r.tools.length, 0) / n),
    recovered: failed.filter((r) => r.recovered).length,
    failures: failed.length,
    used: rows.filter((r) => r.skills.length).length,
    tools: [...new Set(rows.flatMap((r) => r.tools))].map((tool) => [
      tool,
      rows.filter((r) => r.tools.includes(tool)).length,
    ]),
  }
}
export function analyse(groups, trials, priority) {
  requireThat(['quality', 'cheap', 'fast', 'steady'].includes(priority), '请选择优化目标')
  const rows = groups.map((g) => stats(g.name, g.id, g.rows))
  const valid = rows.filter((r) => !r.errors && r.wins)
  const top = (key, filter = () => true) =>
    valid.filter(filter).sort((a, b) => key(b) - key(a) || b.rate - a.rate)[0]?.id
  const picks = {
    quality: top((r) => r.rate),
    fast: top(
      (r) => -r.ms,
      (r) => r.ms !== null,
    ),
    cheap: top(
      (r) => -r.cost,
      (r) => r.cost !== null,
    ),
    steady: top(
      (r) => r.allPass,
      () => trials >= 2,
    ),
  }
  const winner = rows.find((r) => r.id === picks[priority])
  const effects = groups.slice(1).map((g, i) => {
    const r = rows[i + 1],
      control = g.control || groups[0].rows,
      a = stats('A', 'baseline', control)
    const delta = (k) => (a[k] === null || r[k] === null ? null : round(r[k] - a[k]))
    const cases = g.rows.map((v, j) => ({
      id: v.id,
      trial: v.trial,
      before: control[j].pass,
      after: v.pass,
      tools: v.tools,
      diff: v.diff,
      skills: v.skills,
    }))
    return {
      name: g.name,
      rate: delta('rate'),
      ms: delta('ms'),
      tokens: delta('tokens'),
      context: delta('context'),
      cases,
    }
  })
  const interaction =
    groups.length === 4 && groups[3].joint && !rows.some((r) => r.errors)
      ? round(rows[3].rate - rows[1].rate - rows[2].rate + rows[0].rate)
      : null
  const advice = []
  if (rows.some((r) => r.errors)) advice.push('存在执行异常，相关配置不参与推荐。')
  if (trials < 3) advice.push('每例少于 3 轮，建议增加轮次验证稳定性。')
  if (interaction !== null && Math.abs(interaction) >= 10)
    advice.push('组合效应偏离单项之和，建议分别复测两个开关，暂不能认定冲突。')
  if (rows.some((r) => !r.routes.length)) advice.push('部分请求没有模型路由证据，请核对实际配置。')
  if (!winner) advice.push('当前目标缺少可用数据，暂不推荐配置。')
  else if (winner.rate < rows[0].rate) advice.push('推荐项通过率低于基线，请权衡速度或成本。')
  return { rows, effects, interaction, priority, picks, winner: winner?.id, advice }
}
