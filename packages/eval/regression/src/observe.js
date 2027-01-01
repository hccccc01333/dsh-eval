import { digest, redact } from './common.js'
import { turns, mine, extractRules } from './miner.js'

const norm = (s) => s.normalize('NFKC').trim().replace(/\s+/g, ' ')
export const labels = {
  correction: '明确纠正',
  repeat: '重复请求',
  takeover: '人工接管',
  undo: '要求撤回',
  loop: '重复调用',
  tool: '工具报错',
  dispute: '完成后被质疑',
  interrupt: '异常中断',
}
export function observe(events) {
  const entries = turns(events),
    result = mine(events, true),
    days = {}
  const known = new Map(result.candidates.flatMap((c) => c.evidence.map((e) => [e.userSeq, c])))
  const bySeq = new Map(entries.map((t) => [t.seq, t]))
  let current
  for (const [i, e] of events.entries()) {
    if (e.type === 'user/message') {
      current = bySeq.get(e.seq ?? i)
      if (current) Object.assign(current, { time: e.time, callsSeen: new Map(), errors: 0 })
    }
    if (!current) continue
    if (e.type === 'tool/call' && e.data?.name) {
      const key = digest([e.data.name, e.data.arguments])
      const n = 1 + (current.callsSeen.get(key) || 0)
      current.callsSeen.set(key, n)
      if (n >= 3) current.loop = true
    }
    if (e.type === 'tool/result') {
      if (e.data?.isError || e.data?.message?.isError || e.data?.result?.isError || e.data?.error)
        current.errors++
      else if (current.errors) current.recovered = true
    }
    if (e.type === 'turn/end') current.ended = e.data?.reason?.kind === 'completed'
  }
  const pool = new Map(result.candidates.map((c) => [c.id, c]))
  for (const [i, t] of entries.entries()) {
    const next = entries[i + 1],
      reply = next?.prompt || ''
    const date =
      Number.isFinite(t.time) && t.time > 0 && t.time < 8640000000000000
        ? new Date(t.time).toISOString().slice(0, 10)
        : 'unknown'
    const d = (days[date] ??= { turns: 0, signals: 0, recovered: 0, completed: 0 })
    d.turns++
    if (t.ended) d.completed++
    if (t.recovered) d.recovered++
    const flags = {
      correction: known.has(t.seq),
      repeat: norm(t.prompt) === norm(reply) && norm(reply).length >= 4,
      takeover: /我自己(?:来|做|处理|改)|我来接管|i['’]ll (?:take over|do it myself)/i.test(reply),
      undo: /^(?:请|先|帮我)?(?:撤销|撤回|还原|回滚|退回上|undo\b|revert\b)/i.test(reply),
      loop: t.loop,
      tool: t.errors,
      interrupt: t.incomplete,
      dispute:
        /已完成|已修复|已解决|已成功|done\b|fixed\b/i.test(t.answer) &&
        /没(?:有)?(?:完成|解决|修好|生效)|还是(?:报错|不行)|仍然|still (?:broken|fails)/i.test(reply),
    }
    const keys = Object.keys(flags).filter((k) => flags[k])
    if (!keys.length) continue
    d.signals++
    for (const k of keys) d[k] = (d[k] || 0) + 1
    if (flags.correction || !keys.some((k) => k !== 'interrupt') || (!t.answer && !t.calls.length)) continue
    const prompt = redact(t.prompt)
    if (prompt.length > 6000) continue
    const checks = extractRules(prompt)
    if (checks.some((c) => c.kind === 'no-write')) checks.push({ kind: 'unchanged' })
    const id = 'c-' + digest([prompt, checks]).slice(0, 12)
    if (!pool.has(id)) pool.set(id, { id, prompt, checks, files: {}, evidence: [] })
    pool.get(id).evidence.push({
      userSeq: t.seq,
      correctionSeq: next?.seq ?? t.seq,
      failed: [],
      tools: t.calls.map(redact),
      correction: '待核实 · ' + keys.map((k) => labels[k]).join('、'),
    })
  }
  return { ...result, candidates: [...pool.values()], days }
}
export function periods(days, now) {
  const day = 86400000,
    end = Math.floor(now / day)
  function range(n, shift) {
    const totals = { turns: 0, signals: 0, completed: 0, recovered: 0 }
    const timeline = []
    for (let i = n - 1 + shift; i >= shift; i--) {
      const key = new Date((end - i) * day).toISOString().slice(0, 10)
      const d = days[key] || {}
      for (const [k, v] of Object.entries(d)) totals[k] = (totals[k] || 0) + v
      timeline.push({ day: key, turns: d.turns || 0, signals: d.signals || 0 })
    }
    return { ...totals, timeline }
  }
  return Object.fromEntries(
    [7, 30, 90].map((n) => {
      const cur = range(n, 0),
        prev = range(n, n)
      const delta =
        cur.turns && prev.turns
          ? Math.round((cur.signals / cur.turns - prev.signals / prev.turns) * 1000) / 10
          : null
      return [n, { ...cur, delta, alert: cur.turns >= 10 && prev.turns >= 10 && delta >= 10 }]
    }),
  )
}
