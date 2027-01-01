// Main observations and targeted follow-up samples stay separate to avoid
// presenting an adaptively selected retest as an independent benchmark.
import { digest } from './common.js'

const rate = (n, d) => Math.round((n * 1000) / d) / 10
export function wilson(passed, total) {
  if (!total) return null
  const z = 1.959963984540054,
    p = passed / total
  const center = p + (z * z) / (2 * total)
  const half = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total)
  return [
    rate(Math.max(0, center - half), 1 + (z * z) / total),
    rate(Math.min(1 + (z * z) / total, center + half), 1 + (z * z) / total),
  ]
}
function paired(a, b) {
  const valid = a
    .map((x, i) => [x.pass, b[i].pass])
    .filter((pair) => pair.every((value) => typeof value === 'boolean'))
  const left = valid.filter(([v]) => v).length,
    right = valid.filter(([, v]) => v).length
  const n = valid.length
  return {
    n,
    left,
    right,
    errors: a.length - n,
    interval: wilson(right, n),
    unstable: (left > 0 && left < n) || (right > 0 && right < n),
    losses: valid.filter(([x, y]) => x && !y).length,
    gains: valid.filter(([x, y]) => !x && y).length,
  }
}
export function reliability(cases) {
  const items = cases.map((c) => {
    const main = paired(c.a, c.b)
    const extra = c.recheck ? paired(c.recheck.a, c.recheck.b) : null
    const decline = main.left > main.right
    const repeated = !!(decline && extra && !extra.errors && extra.left > extra.right)
    const state =
      main.errors || extra?.errors
        ? '执行异常'
        : repeated
          ? '复测仍退化'
          : decline && extra
            ? '未复现'
            : decline
              ? '疑似退化'
              : main.unstable
                ? '结果波动'
                : main.n < 3
                  ? '样本偏少'
                  : '本次稳定'
    return { id: c.id, ...main, extra, state }
  })
  const total = (key) => items.reduce((s, c) => s + c[key], 0)
  const n = total('n'),
    right = total('right')
  const unstable = items.filter((c) => c.unstable).length
  const uncertain = items.filter((c) => c.n < 3).length
  const repeated = items.filter((c) => c.state === '复测仍退化').length
  const errors = total('errors')
  return {
    items,
    n,
    right,
    interval: wilson(right, n),
    unstable,
    uncertain,
    errors,
    repeated,
    losses: total('losses'),
    gains: total('gains'),
    reviewed: items.filter((c) => c.extra).length,
    verdict:
      errors || items.some((c) => c.extra?.errors)
        ? '有异常待排查'
        : repeated
          ? '退化重复出现'
          : items.some((c) => c.state === '疑似退化')
            ? '疑似退化'
            : uncertain
              ? '样本偏少'
              : unstable
                ? '存在波动'
                : '本批次稳定',
  }
}
export function auditSuite(cases) {
  const issues = [],
    seen = new Map(),
    rules = new Set()
  for (const item of cases) {
    const add = (reason) => issues.push({ id: item.id, reason })
    const task = digest([
      item.prompt.normalize('NFKC').trim().replace(/\s+/gu, ' '),
      Object.entries(item.files).sort(),
    ])
    const checks = item.checks.map((c) => [c.kind, c.path, c.value])
    const signature = digest(checks.sort())
    if (seen.has(task)) {
      const prior = seen.get(task)
      add((prior.signature === signature ? '任务与规则重复 · ' : '同一任务不同规则 · ') + prior.id)
    } else seen.set(task, { id: item.id, signature })
    if (new Set(checks.map(digest)).size !== checks.length) add('检查规则重复')
    const exact = item.checks.filter((c) => c.kind === 'exact').map((c) => c.value)
    const contains = item.checks.filter((c) => c.kind === 'contains').map((c) => c.value)
    const excludes = item.checks.filter((c) => c.kind === 'excludes').map((c) => c.value)
    if (
      new Set(exact).size > 1 ||
      exact.some((t) => contains.some((v) => !t.includes(v))) ||
      [...exact, ...contains].some((t) => excludes.some((v) => t.includes(v)))
    )
      add('检查条件互相冲突')
    if (exact.some((t) => t.length >= 4 && item.prompt.includes(t)))
      add('原文包含目标答案，请核对是否刻意要求复述')
    if (/\[(SECRET|KEY|PRIVATE KEY|EMAIL|PHONE|HOME)\]/.test(item.prompt))
      add('包含脱敏占位符，请核对任务完整性')
    for (const c of item.checks) rules.add(c.kind)
  }
  return { total: cases.length, distinct: seen.size, kinds: rules.size, issues }
}
