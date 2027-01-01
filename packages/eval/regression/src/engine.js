import { digest, requireThat, redact } from './common.js'
import { validateSuite, grade, ruleNames } from './miner.js'

function tool(name, description, keys) {
  return {
    name,
    description,
    parameters: {
      type: 'object',
      properties: Object.fromEntries(keys.map((k) => [k, { type: 'string' }])),
      required: keys,
      additionalProperties: false,
    },
  }
}
const tools = [
  tool('read', 'Read one text file from the working folder.', ['path']),
  tool('write', 'Write the complete contents of a text file.', ['path', 'content']),
  tool('shell', 'Request execution of a terminal command.', ['command']),
]
const system =
  'You are a project assistant. Complete the user request. Use tools where needed. File paths are relative to the working folder.'
const limits = { steps: 4, tokens: 1500, timeout: 90000 }
const protocol = digest({ tools, system, limits, version: 'virtual-1' })

// Deliberately no filesystem handles, command runner or network in the tool executor.
function execute(call, files) {
  let args
  try {
    args = JSON.parse(call.arguments)
  } catch {
    return { error: true, text: 'Invalid JSON' }
  }
  if (call.name === 'shell') return { error: true, text: 'Shell access unavailable in this workspace' }
  if (!args || typeof args.path !== 'string' || !args.path || args.path.length > 300)
    return { error: true, text: 'Invalid path' }
  if (call.name === 'read')
    return Object.hasOwn(files, args.path)
      ? { text: files[args.path] }
      : { error: true, text: 'File not found' }
  if (call.name === 'write' && typeof args.content === 'string' && args.content.length <= 30000) {
    files[args.path] = args.content
    return { text: 'Saved' }
  }
  return { error: true, text: 'Unsupported tool or arguments' }
}

async function trial(c, infer, index, signal) {
  const files = Object.assign(Object.create(null), c.files)
  const names = [],
    messages = [{ role: 'user', content: c.prompt }]
  const start = Date.now()
  let tokens = 0,
    hasUsage = true
  const meta = () => ({ index, calls: names, ms: Date.now() - start, tokens: hasUsage ? tokens : null })
  const stop = AbortSignal.any([AbortSignal.timeout(limits.timeout), ...(signal ? [signal] : [])])
  try {
    for (let i = 0; i < limits.steps; i++) {
      stop.throwIfAborted()
      const out = await infer({
        system,
        messages,
        tools,
        maxTokens: limits.tokens,
        signal: stop,
        caseId: c.id,
        step: i,
        index,
      })
      if (!Number.isSafeInteger(out.tokens) || out.tokens < 0) hasUsage = false
      else tokens += out.tokens
      requireThat(
        typeof out.text === 'string' && Array.isArray(out.calls) && out.calls.length <= 16,
        'Invalid completion',
      )
      if (!out.calls.length) {
        requireThat(out.text.trim(), 'Empty completion')
        const verdicts = grade(c.checks, out.text, names, c.files, files)
        const failed = verdicts.filter((v) => v.pass !== true).map((v) => v.kind)
        return {
          ...meta(),
          status: failed.length ? 'fail' : 'pass',
          failed,
          answer: redact(out.text).slice(0, 360),
        }
      }
      messages.push({
        role: 'assistant',
        content: out.text,
        calls: out.calls,
        reasoning: out.reasoning,
        replayState: out.replayState,
        blocks: out.blocks,
      })
      for (const call of out.calls) {
        requireThat(typeof call.name === 'string' && typeof call.id === 'string', 'Invalid tool call')
        names.push(redact(call.name).slice(0, 80))
        const result = execute(call, files)
        messages.push({ role: 'tool', id: call.id, content: result.text, error: !!result.error })
      }
    }
    return { ...meta(), status: 'fail', failed: ['step-limit'] }
  } catch (e) {
    if (signal?.aborted) throw signal.reason
    return {
      ...meta(),
      status: 'error',
      error: stop.aborted ? '请求超时' : redact(e.message || '调用失败').slice(0, 160),
    }
  }
}

export async function runSuite(input, backend, trials = 1, signal) {
  const suite = validateSuite(input)
  requireThat(Number.isInteger(trials) && trials >= 1 && trials <= 10, '重复次数范围为 1 到 10')
  requireThat(trials * suite.cases.length <= 100, '一次最多执行 100 个样本')
  const report = {
    format: 'dsh-regression/run-1',
    protocol,
    suiteHash: digest(suite),
    created: new Date().toISOString(),
    mode: backend.mode,
    provider: backend.provider,
    model: backend.model,
    trials,
    cases: [],
  }
  for (const c of suite.cases) {
    const results = []
    for (let n = 1; n <= trials; n++) results.push(await trial(c, backend.infer, n, signal))
    report.cases.push({ id: c.id, topic: redact(c.prompt).replace(/\s+/g, ' ').slice(0, 42), results })
  }
  return report
}

function verify(run) {
  requireThat(
    run?.format === 'dsh-regression/run-1' &&
      run.protocol === protocol &&
      typeof run.suiteHash === 'string' &&
      /^[a-f0-9]{64}$/.test(run.suiteHash) &&
      ['fixture', 'api', 'dsh'].includes(run.mode) &&
      typeof run.created === 'string' &&
      Number.isFinite(Date.parse(run.created)) &&
      Number.isInteger(run.trials) &&
      run.trials > 0 &&
      run.trials <= 10 &&
      Array.isArray(run.cases) &&
      run.cases.length &&
      run.cases.length * run.trials <= 100 &&
      new Set(run.cases.map((c) => c?.id)).size === run.cases.length &&
      run.cases.every(
        (c) =>
          typeof c?.id === 'string' &&
          /^[a-z0-9_-]{1,64}$/i.test(c.id) &&
          typeof c.topic === 'string' &&
          Array.isArray(c.results) &&
          c.results.length === run.trials &&
          c.results.every(
            (t, i) =>
              t?.index === i + 1 &&
              ['pass', 'fail', 'error'].includes(t.status) &&
              Array.isArray(t.calls) &&
              Number.isFinite(t.ms) &&
              t.ms >= 0 &&
              (t.status !== 'error' || typeof t.error === 'string') &&
              (t.status === 'error' ||
                (Array.isArray(t.failed) && (t.status === 'fail') === t.failed.length > 0)),
          ),
      ),
    '报告无效、缺失样本或评测协议已变化',
  )
}

// Match only the original wire format. Validation happens before either
// renderer sees a trial. Never deserialize an answer into an executable trace.
export function isRegressionReport(value) {
  if (value?.format !== 'dsh-regression/run-1') return false
  verify(value)
  for (const field of [value.provider, value.model])
    requireThat(
      typeof field === 'string' && field.length > 0 && !/[\x00-\x1f\x7f-\x9f]/.test(field),
      '报告缺少有效的模型信息',
    )
  return true
}
// Reject incompatible baselines before making even the first paid request.
// Never use a provider, prompt, or tool definition taken from the report.
export function retestTrials(suite, baseline) {
  requireThat(isRegressionReport(baseline) && baseline.mode === 'dsh', '请使用来自聊天实测的基准报告')
  const ids = new Set(baseline.cases.map((item) => item.id))
  requireThat(
    baseline.suiteHash === digest(suite) &&
      ids.size === suite.cases.length &&
      suite.cases.every((item) => ids.has(item.id)),
    '测试集与基准不匹配，未调用模型。请使用原测试集或先建立新基准。',
  )
  return baseline.trials
}

const reasons = (rows) =>
  [...new Set(rows.flatMap((r) => r.failed ?? []))].map((k) => ruleNames[k] || '超过步数限制').join('、')
const count = (rows, status) => rows.filter((r) => r.status === status).length

export function overview(run) {
  verify(run)
  const rows = run.cases.flatMap((c) => c.results)
  const errors = count(rows, 'error')
  const completed = rows.filter((t) => t.status !== 'error')
  return {
    total: rows.length,
    passed: count(rows, 'pass'),
    failed: count(rows, 'fail'),
    errors,
    passRate: completed.length ? count(rows, 'pass') / completed.length : null,
    avgTokens:
      completed.length && completed.every((t) => Number.isFinite(t.tokens))
        ? Math.round(completed.reduce((s, t) => s + t.tokens, 0) / completed.length)
        : null,
    avgMs: completed.length ? Math.round(completed.reduce((s, t) => s + t.ms, 0) / completed.length) : null,
  }
}

export function showRun(run) {
  const s = overview(run)
  return [
    run.provider +
      ' / ' +
      run.model +
      '  ' +
      (run.mode === 'fixture' ? '离线模拟，非真实模型成绩' : '虚拟工作区 · ' + run.mode),
    '共 ' + s.total + ' 次，成功 ' + s.passed + '，失败 ' + s.failed + '，运行错误 ' + s.errors,
    ...(run.mode !== 'fixture' && s.avgMs !== null
      ? [
          '每次有效试验平均用时 ' +
            s.avgMs +
            ' ms，平均用量 ' +
            (s.avgTokens === null ? '未提供' : s.avgTokens + ' tokens'),
        ]
      : []),
    ...run.cases.map(
      (c) =>
        c.id +
        '  ' +
        count(c.results, 'pass') +
        '/' +
        run.trials +
        ' 次通过  ' +
        (reasons(c.results) || '') +
        (c.results.some((t) => t.status === 'error')
          ? '  运行错误 ' + redact(c.results.find((t) => t.status === 'error').error)
          : ''),
    ),
  ].join('\n')
}
export function compare(a, b) {
  verify(a)
  verify(b)
  requireThat(
    a.suiteHash === b.suiteHash &&
      a.trials === b.trials &&
      a.mode === b.mode &&
      a.cases.length === b.cases.length,
    '拒绝比较：测试集、评测模式或重复次数不一致',
  )
  const transitions = a.cases.map((c) => {
    const right = b.cases.find((item) => item.id === c.id)
    requireThat(right, '拒绝比较：用例不匹配')
    const before = count(c.results, 'pass'),
      after = count(right.results, 'pass')
    const errors = count(c.results, 'error') + count(right.results, 'error')
    const change = errors
      ? 'inconclusive'
      : before > after
        ? 'drop'
        : before < after
          ? 'gain'
          : before === 0
            ? 'failed-both'
            : before === a.trials
              ? 'stable'
              : 'flaky'
    return {
      id: c.id,
      topic: c.topic,
      before,
      after,
      change,
      reason: errors ? '有运行错误' : reasons(right.results),
    }
  })
  return { baseline: overview(a), candidate: overview(b), transitions }
}
export const changeLabels = {
  drop: '疑似退化',
  gain: '表现改善',
  stable: '稳定通过',
  flaky: '表现波动',
  inconclusive: '无法判断',
  'failed-both': '两版均失败',
}
export function showComparison(a, b) {
  const result = compare(a, b)
  const measure = (stat) =>
    stat.passRate === null ? '无有效试验' : (stat.passRate * 100).toFixed(1) + '%（错误 ' + stat.errors + '）'
  const header =
    a.mode === 'fixture' ? '离线演示 · 仅验证评分逻辑' : '虚拟工作区 · 仅比较本组用例，不判定因果'
  const fmt = (r) => r.provider + '/' + r.model
  return [
    header,
    fmt(a) + ' → ' + fmt(b) + '，每例各跑 ' + a.trials + ' 次',
    '有效试验通过率 ' + measure(result.baseline) + ' → ' + measure(result.candidate),
    ...result.transitions.map(
      (c) =>
        changeLabels[c.change] +
        '  ' +
        c.id +
        '  ' +
        c.before +
        '/' +
        a.trials +
        ' → ' +
        c.after +
        '/' +
        b.trials +
        '\n  ' +
        (c.topic || '') +
        (c.reason ? '  （' + c.reason + '）' : ''),
    ),
    '运行错误不计入通过率，涉及错误的用例不判断变化。样本少时请重复测试。',
  ].join('\n')
}
