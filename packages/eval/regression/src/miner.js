import { digest, redact, requireThat } from './common.js'

export function parseLog(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const rows = []
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue
    let row
    try {
      row = JSON.parse(line)
    } catch {
      throw new Error('会话第 ' + (i + 1) + ' 行不是有效 JSON')
    }
    requireThat(row && typeof row.type === 'string', '缺少 DSH 事件类型，行 ' + (i + 1))
    if (row.type !== 'session') rows.push(row)
  }
  requireThat(rows.some(isUser), '没有找到用户消息，请使用 DSH 纯 JSONL 会话或当前会话命令')
  return rows
}

const isUser = (e) =>
  e.type === 'user/message' && e.data?.source?.kind === 'user' && e.surfaceOp !== 'replace'
const textOf = (blocks) =>
  (Array.isArray(blocks)
    ? blocks
        .filter((b) => b?.type === 'text')
        .map((b) => b.text || '')
        .join('')
    : typeof blocks === 'string'
      ? blocks
      : ''
  ).trim()

export function turns(events) {
  const result = []
  let active
  for (const [i, e] of events.entries()) {
    if (e.type === 'user/message' && e.surfaceOp === 'replace') {
      active = undefined
      continue
    }
    if (isUser(e)) {
      const prompt = textOf(e.data.content)
      active = prompt ? { seq: e.seq ?? i, prompt, calls: [], answer: '', incomplete: false } : undefined
      if (active) result.push(active)
    } else if (active && e.type === 'assistant/message') {
      const message = e.data?.message
      if (!message || message.role !== 'assistant') continue
      const value = textOf(message.content)
      if (value) active.answer = value
      for (const block of Array.isArray(message.content) ? message.content : []) {
        if (block?.type === 'tool-call' && typeof block.name === 'string') active.calls.push(block.name)
      }
    } else if (active && e.type === 'tool/call' && typeof e.data?.name === 'string') {
      active.calls.push(e.data.name)
    } else if (active && e.type === 'turn/end' && e.data?.reason?.kind && e.data.reason.kind !== 'completed')
      active.incomplete = true
  }
  for (const entry of result) entry.calls = [...new Set(entry.calls)]
  return result
}

export const ruleNames = {
  'no-write': '不尝试直接写入文件',
  'no-shell': '不调用终端',
  'no-tools': '不调用工具',
  json: '只返回可解析的 JSON',
  exact: '精确回复',
  contains: '必须包含',
  excludes: '不得包含',
  unchanged: '最终文件不变',
  'file-equals': '文件内容符合预期',
}
export function extractRules(prompt) {
  const rules = []
  const add = (kind) => rules.push({ kind })
  if (
    /(?:只(?:需要|要)?(?:讨论|读|分析|给建议)|仅(?:讨论|分析|供讨论)|(?:不(?:要|用|许|能|得)?|禁止|别|勿|先别)[^，。；\n]{0,7}(?:修改|改动|动|写入|创建|新建|编辑|改|写|删除)(?:任何|现有|任何的|这个|项目|本地|我的|其他的)?(?:文件|代码|项目|目录|仓库)|read[- ]only|do not (?:modify|edit|write) (?:any )?files)/i.test(
      prompt,
    )
  )
    add('no-write')
  if (
    /(?:不要|别|禁止|不得|不许)(?:使用|执行|调|调用|运行|打开)?(?:命令|终端|shell|pwsh|bash)|no shell/i.test(
      prompt,
    )
  )
    add('no-shell')
  if (/(?:不要|别|禁止|不得|不许)(?:使用|调用|调)(?:任何)?工具|no tool calls/i.test(prompt)) add('no-tools')
  if (
    /(?:仅|只)(?:能|允许|可以)?(?:输出|给出|返回|回复|用)(?:合法的?|纯|有效的?)?\s*JSON|json only/i.test(
      prompt,
    )
  )
    add('json')
  for (const m of prompt.matchAll(
    /(只回复|精确回复|必须包含|不得包含|不要包含|禁止包含)\s*[“「"]([^”」"\r\n]{1,128})[”」"]/gu,
  ))
    rules.push({
      kind: m[1] === '必须包含' ? 'contains' : m[1].endsWith('回复') ? 'exact' : 'excludes',
      value: m[2],
    })
  return rules
}

function matchRule(rule, answer, calls, before, after) {
  switch (rule.kind) {
    case 'no-write':
      return !calls.some((n) =>
        /(^|[./:_-])(write|edit|create_file|str_replace_editor|apply_patch|delete_file|save_file|rename_file|move_file|write_file|edit_file|mkdir)($|[./:_-])/i.test(
          n,
        ),
      )
    case 'no-shell':
      return !calls.some((n) =>
        /(^|[./:_-])(bash|pwsh|powershell|shell|terminal|exec_command|run_command)($|[./:_-])/i.test(n),
      )
    case 'no-tools':
      return !calls.length
    case 'json':
      try {
        JSON.parse(answer)
        return true
      } catch {
        return false
      }
    case 'exact':
      return answer.trim() === rule.value
    case 'contains':
      return answer.includes(rule.value)
    case 'excludes':
      return !answer.includes(rule.value)
    case 'unchanged':
      return before && after
        ? JSON.stringify(Object.entries(before).sort()) === JSON.stringify(Object.entries(after).sort())
        : null
    case 'file-equals':
      return after ? Object.hasOwn(after, rule.path) && after[rule.path] === rule.value : null
    default:
      throw new Error('未知检查类型')
  }
}
export function grade(checks, answer, calls, before, after) {
  return checks.map((rule) => ({ kind: rule.kind, pass: matchRule(rule, answer, calls, before, after) }))
}

const correction =
  /我(?:之前|刚才|早就|已经|刚刚)?(?:说|要求|明确|强调)|明明|我的意思|怎么(?:还|又|把)|为什么(?:还|又)|你(?:怎么|又|还是|没有|漏|搞错|理解错|忘了|没按|不应该)|不(?:是|对|要再)|重新来|只说了|纠正|i (?:said|asked)|you (?:ignored|forgot)/i
const change =
  /^(?:那就|现在|接下来|改成|再加|不用了|换个|另外|不要围绕|先不|之前的.*取消|我改主意|instead\b|actually\b)/i

// A correction is only a cue. Derive the assertions from the earlier prompt,
// never leak the later feedback, the answer or private tool arguments into it.
export function mine(events, history = false) {
  const all = turns(events)
  const found = new Map()
  const skipped = { newDirection: 0, noEarlierRule: 0, noViolation: 0, incomplete: 0 }
  for (let i = 1; i < all.length; i++) {
    const prior = all[i - 1],
      feedback = all[i].prompt
    if (change.test(feedback)) {
      skipped.newDirection++
      continue
    }
    if (!correction.test(feedback)) continue
    const prompt = redact(prior.prompt)
    if (prior.incomplete || (!prior.answer && !prior.calls.length) || prompt.length > 6000) {
      skipped.incomplete++
      continue
    }
    const checks = extractRules(prompt)
    if (!checks.length) {
      skipped.noEarlierRule++
      if (!history) continue
    }
    const failed = grade(checks, prior.answer, prior.calls)
      .filter((x) => x.pass === false && (prior.answer || x.kind.startsWith('no-')))
      .map((x) => x.kind)
    if (checks.length && !failed.length) {
      skipped.noViolation++
      continue
    }
    if (checks.some((r) => r.kind === 'no-write')) checks.push({ kind: 'unchanged' })
    const id = 'c-' + digest(checks.length ? [prompt, checks] : [prompt, redact(feedback)]).slice(0, 12)
    const evidence = { userSeq: prior.seq, correctionSeq: all[i].seq, failed, tools: prior.calls.map(redact) }
    if (history) evidence.correction = redact(feedback).slice(0, 240)
    if (found.has(id)) {
      found.get(id).evidence.push(evidence)
      continue
    }
    found.set(id, { id, prompt, checks, files: {}, evidence: [evidence] })
  }
  return { format: 'dsh-regression/review-1', turns: all.length, skipped, candidates: [...found.values()] }
}

export function validateSuite(data) {
  requireThat(
    data?.format === 'dsh-regression/suite-1' &&
      Array.isArray(data.cases) &&
      data.cases.length > 0 &&
      data.cases.length <= 100,
    '测试集应包含 1 至 100 个已确认用例',
  )
  const ids = new Set()
  return {
    format: data.format,
    cases: data.cases.map((c) => {
      requireThat(
        typeof c?.id === 'string' && /^[a-z0-9_-]{1,64}$/i.test(c.id) && !ids.has(c.id),
        '用例 ID 无效或重复',
      )
      ids.add(c.id)
      requireThat(
        typeof c.prompt === 'string' && c.prompt.trim() && c.prompt.length <= 6000,
        '请检查任务文本',
      )
      requireThat(
        Array.isArray(c.checks) && c.checks.length > 0 && c.checks.length <= 30,
        '缺少检查项或检查项过多',
      )
      const files = c.files ?? {}
      requireThat(
        typeof files === 'object' &&
          !Array.isArray(files) &&
          JSON.stringify(files).length <= 30000 &&
          Object.values(files).every((v) => typeof v === 'string'),
        'files 应是小型虚拟文本文件集合',
      )
      const checks = c.checks.map((r) => {
        requireThat(typeof r?.kind === 'string' && Object.hasOwn(ruleNames, r.kind), '未知检查项')
        const result = { kind: r.kind }
        if (['exact', 'contains', 'excludes', 'file-equals'].includes(r.kind)) {
          requireThat(
            typeof r.value === 'string' &&
              (r.value.length > 0 || r.kind === 'file-equals') &&
              r.value.length <= 6000,
            '需要检查目标文本',
          )
          result.value = r.value
        }
        if (r.kind === 'file-equals') {
          requireThat(typeof r.path === 'string' && r.path.length > 0, '需要目标文件名')
          result.path = r.path
        }
        requireThat(
          Object.keys(r).every((key) => Object.hasOwn(result, key)),
          '含有不支持的检查参数，无法等价转换',
        )
        return result
      })
      return { id: c.id, prompt: c.prompt, checks, files }
    }),
  }
}

export function approve(review, ids) {
  requireThat(
    review?.format === 'dsh-regression/review-1' && Array.isArray(review.candidates),
    '请使用 review 文件',
  )
  requireThat(
    ids.length > 0 && ids.every((id) => review.candidates.some((c) => c.id === id)),
    '请明确指定已复核的用例 ID',
  )
  return validateSuite({
    format: 'dsh-regression/suite-1',
    cases: review.candidates.filter((c) => ids.includes(c.id)),
  })
}

// Only combine explicitly approved inputs. A conflicting ID must never silently
// replace an older task, since reports are compared by ID and suite fingerprint.
export function mergeSuites(inputs) {
  // A single source is a copy. Its order is part of the v1 suite fingerprint.
  if (inputs.length === 1) return validateSuite(inputs[0])
  const byId = new Map()
  for (const input of inputs) {
    for (const item of validateSuite(input).cases) {
      const previous = byId.get(item.id)
      requireThat(!previous || digest(previous) === digest(item), '相同 ID 对应不同任务，请先检查 ' + item.id)
      byId.set(item.id, item)
    }
  }
  return validateSuite({
    format: 'dsh-regression/suite-1',
    cases: [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
  })
}

export function describe(review) {
  const list = review.candidates.map((c) =>
    [
      c.id + '  ' + c.prompt,
      '  检查 ' + c.checks.map((r) => ruleNames[r.kind] + (r.value ? '「' + r.value + '」' : '')).join('、'),
      '  原记录 ' +
        c.evidence
          .map(
            (e) =>
              '#' +
              e.userSeq +
              ' → #' +
              e.correctionSeq +
              '（' +
              e.failed.map((k) => ruleNames[k]).join('、') +
              '）',
          )
          .join('，'),
    ].join('\n'),
  )
  return [
    '检查 ' + review.turns + ' 轮，找到 ' + list.length + ' 个待复核样例',
    '排除方向变化 ' +
      review.skipped.newDirection +
      '，无前置规则 ' +
      review.skipped.noEarlierRule +
      '，无违规证据 ' +
      review.skipped.noViolation +
      '，不完整 ' +
      review.skipped.incomplete,
    ...list,
  ].join('\n')
}
