import { test, expect, vi, afterEach } from 'vitest'
import { apply } from '../client.js'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
class Node {
  constructor(tag) {
    this.tag = tag
    this.children = []
    this.style = {
      setProperty: (key, v) => {
        this.style[key] = v
      },
    }
    this.isConnected = true
  }
  append(n) {
    this.children.push(n)
  }
  set textContent(s) {
    this.text = s
    this.children = []
  }
  get textContent() {
    return this.text + this.children.map((c) => c.textContent).join('')
  }
  get all() {
    return [this, ...this.children.flatMap((c) => c.all)]
  }
  querySelector(tag) {
    const el = new Node(tag)
    this.append(el)
    return el
  }
  showModal() {}
}
function setup() {
  const body = new Node('body')
  vi.stubGlobal('document', { body, createElement: (tag) => new Node(tag) })
  const data = {
    names: ['agent', 'second'],
    name: 'agent',
    current: 'a',
    revision: 'rev',
    policy: { mode: 'manual', minutes: 60, daily: 80, paused: false },
    used: 3,
    maximum: 10,
    canRun: true,
    busy: false,
    records: [
      {
        id: 'a',
        at: 1000,
        group: 'x',
        source: 'manual',
        a: 50,
        b: 50,
        trials: 2,
        skills: [{ name: 'format', a: 50, b: 50 }],
        regressed: 1,
        improved: 1,
        errors: 0,
        candidate: 'abcd',
        baseline: 'xyz',
      },
    ],
    stats: { min: 50, max: 50, count: 1, delta: null },
    abilities: [{ name: 'format', min: 0, max: 50, count: 2, delta: 50 }],
    detail: {
      path: '/evidence',
      changes: ['model'],
      cases: [
        {
          id: 'x',
          status: 'regressed',
          a: 2,
          b: 0,
          notes: [
            { status: 'reproduced', reason: 'why', factor: 'skill', control: 2, probe: 0 },
            { status: 'lead' },
          ],
        },
        { id: 'y', status: 'improved', a: 1, b: 2, notes: [] },
        { id: 'z', status: 'error', a: null, b: null, notes: [] },
        { id: 'q', status: 'stable', a: 1, b: 1, notes: [] },
      ],
    },
  }
  let menu
  const response = () => ({ ok: true, value: { result: { text: JSON.stringify(data) } } })
  const execute = vi.fn(async () => response())
  apply({
    effect: (f) => f(),
    commandUi: { decorate: (m) => (menu = m) },
    remote: { commands: { execute } },
    sessions: { binding: () => ({ session: {} }) },
  })
  const open = () => menu.ui.onSelect({ id: 'panel' }, { sessionId: 's' })
  const find = (tag, text) => body.all.find((n) => n.tag === tag && (n.text === text || n.ariaLabel === text))
  const click = async (text) => {
    find('button', text).onclick()
    await vi.advanceTimersByTimeAsync(0)
  }
  const choose = async (text, v) => {
    const el = find('select', text)
    el.value = v
    el.onchange()
    await vi.advanceTimersByTimeAsync(0)
  }
  vi.useFakeTimers()
  return { open, execute, data, find, click, choose, body }
}
test('profile panel browses evidence and comparable trends, writes only named actions and polls an active rerun', async () => {
  const { open, execute, data, find, click, choose, body } = setup()
  await open()
  expect(body.textContent).toContain('已复现')
  expect(body.textContent).toContain('why')
  expect(body.textContent).toContain('/evidence')
  await click('历史趋势')
  await choose('筛选能力', 'format')
  expect(body.textContent).toContain('+50')
  body.all.find((n) => n.tag === 'button' && n.title?.includes('→')).onclick()
  await vi.advanceTimersByTimeAsync(0)
  expect(execute).toHaveBeenLastCalledWith('s', '/regression panel show agent a', [])
  await click('持续检测')
  await click('候选补丁变化')
  await click('定时检测')
  await click('仅手动')
  find('button', '保存设置').onclick()
  find('button', '保存设置').onclick()
  await vi.advanceTimersByTimeAsync(0)
  expect(execute).toHaveBeenLastCalledWith('s', '/regression panel set agent rev manual 60 80', [])
  data.policy.mode = 'change'
  await click('刷新')
  data.policy.paused = true
  await click('暂停检测')
  expect(execute).toHaveBeenLastCalledWith('s', '/regression panel pause agent rev', [])
  data.policy.paused = false
  await click('恢复检测')
  await choose('选择档案', 'second')
  expect(execute).toHaveBeenLastCalledWith('s', '/regression panel show second', [])
  data.busy = true
  await click('一键复测')
  expect(execute).toHaveBeenLastCalledWith('s', '/regression panel rerun agent rev', [])
  expect(find('button', '复测中…').disabled).toBe(true)
  data.busy = false
  data.message = '未完成'
  data.used = 79
  await vi.advanceTimersByTimeAsync(2000)
  expect(find('button', '今日额度不足').disabled).toBe(true)
  data.message = '上次执行中断'
  data.records[0].a = null
  data.records[0].probeError = true
  data.records.push({ ...data.records[0], id: 'b', group: 'y', errors: 1 })
  await click('刷新')
  await click('回到最新')
  await click('历史趋势')
  expect(body.textContent).toContain('不同组')
  await click(new Date(1000).toLocaleString('zh-CN', { hour12: false }))
  data.detail = { problem: '证据缺失' }
  data.records[0].errors = 1
  data.canRun = false
  await click('刷新')
  expect(body.textContent).toContain('证据缺失')
  await click('历史趋势')
  await click('持续检测')
  expect(body.textContent).toContain('只读档案')
  data.records = []
  data.message = '中断'
  await click('诊断结果')
  await click('刷新')
  expect(body.textContent).toContain('暂无完成')
  execute.mockResolvedValueOnce({ ok: true, value: { result: { kind: 'error', text: '过期' } } })
  await click('刷新')
  expect(body.textContent).toContain('过期')
  await click('刷新档案')
  execute.mockResolvedValueOnce({ ok: false })
  await expect(open()).rejects.toThrow('未能读取')
  execute.mockResolvedValueOnce({ ok: true })
  await expect(open()).rejects.toThrow()
})
test('renders longer history, negative changes and busy state when a dialog closes', async () => {
  const { open, body, click, data, find } = setup()
  const base = data.records[0]
  data.records = Array.from({ length: 14 }, (_, i) => ({
    ...base,
    id: i === 0 ? 'a' : String(i),
    at: 1000 + i * 1000,
    regressed: 0,
  }))
  data.stats.delta = -10
  data.detail.changes = []
  data.busy = true
  await open()
  await click('历史趋势')
  expect(body.textContent).toContain('-10')
  expect(body.all.filter((n) => n.className === 'ev-bar').length).toBe(12)
  find('article', '').isConnected = false
  await vi.advanceTimersByTimeAsync(2000)
})

test('names abilities, distinguishes declining scores from missing results and expands the first diagnosis', async () => {
  const { open, body, data, click } = setup()
  const snapshot = data.records[0]
  snapshot.a = 100
  const first = data.detail.cases[0]
  first.abilities = ['指令遵循']
  first.baseTrials = [true, true]
  first.candidateTrials = [false, false]
  first.notes[0].factor = 'agent-instructions.disabled'
  data.detail.cases[1].abilities = ['y']
  await open()
  expect(body.all.filter((n) => n.tag === 'i').map((n) => n.title)).toEqual([
    '第 1 轮通过',
    '第 2 轮通过',
    '第 1 轮失败',
    '第 2 轮失败',
  ])
  expect(body.textContent).toContain('指令遵循')
  expect(body.textContent).toContain('项目指令开关')
  expect(body.textContent).toContain('下降 50 个百分点')
  expect(body.all.find((n) => n.className === 'ev-case').open).toBe(true)
  snapshot.b = null
  snapshot.a = null
  await click('刷新')
  expect(body.textContent).toContain('暂无有效成绩')
})

test('the sidebar opens the current profile directly and preserves the new session action', async () => {
  const body = new Node('body')
  vi.stubGlobal('document', { body, createElement: (tag) => new Node(tag) })
  const byId = { other: { id: 'other', retainedBy: { preview: 1 } } }
  const execute = vi.fn(async () => ({ ok: true, value: { result: { text: '{"names":[]}' } } }))
  let render
  apply(
    {
      effect() {},
      sessions: { list: { getSnapshot: () => ({ byId }) } },
      remote: { commands: { execute } },
      slots: {
        inject(name, setup) {
          expect(name).toBe('sidebar.session.action')
          return setup()
        },
        register(entry, view) {
          expect(entry.name).toBe('sidebar.session.action')
          render = view
        },
      },
    },
    { Fragment: 'fragment', createElement: (tag, props, ...children) => ({ tag, props, children }) },
  )
  const button = (wide) => {
    const tree = render({ children: 'new session', wide })
    expect(tree.children[0]).toBe('new session')
    return tree.children.find((child) => child.tag === 'button')
  }
  const expanded = button(true)
  const compact = button(false)
  expect(expanded.children).toContain('评测')
  expect(compact.children).not.toContain('评测')
  expect(compact.props['aria-label']).toBe('评测')
  await expanded.props.onClick()
  expect(body.textContent).toContain('请先打开一个会话')
  expect(execute).not.toHaveBeenCalled()
  byId.live = { id: 'live', retainedBy: { mainView: 1 } }
  await Promise.all([compact.props.onClick(), expanded.props.onClick()])
  expect(execute).toHaveBeenCalledTimes(1)
  expect(execute).toHaveBeenCalledWith('live', '/regression panel show', [])
  expect(body.children).toHaveLength(2)
  expect(body.children[1].all.some((node) => node.className === 'ev-profile')).toBe(true)
  byId.live.retainedBy.mainView = 0
  byId.other.retainedBy.mainView = 1
  execute.mockRejectedValueOnce(Error('暂时离线')).mockRejectedValueOnce(Error())
  await expanded.props.onClick()
  expect(execute).toHaveBeenLastCalledWith('other', '/regression panel show', [])
  expect(body.textContent).toContain('暂时离线')
  await compact.props.onClick()
  expect(body.textContent).toContain('未能读取个人档案')
})

test('workbench reviews corrections, curates suites, previews costs, and compares saved reports', async () => {
  const { open, click, choose, find, body, execute, data } = setup()
  data.names = []
  const item = {
    id: 'c-001',
    prompt: '仅分析，禁止修改文件',
    checks: [{ kind: 'no-write' }],
    files: { x: '1' },
    state: 'approved',
    evidence: [{ correction: '我说过只分析' }],
  }
  const catalog = {
    suites: [],
    reports: [],
    benchmarks: ['bench'],
    dashboards: ['chart'],
    model: 'provider/model',
    rules: { 'no-write': '只读', json: 'JSON', 'file-equals': '文件' },
  }
  let items = [],
    archives = [],
    cases = [item]
  let fail = false
  let failSuite = false
  execute.mockImplementation(async (id, line) => {
    const cmd = line.slice('/regression '.length)
    const reply = (v) => ({
      ok: true,
      value: { result: { text: typeof v === 'string' ? v : JSON.stringify(v) } },
    })
    if (fail) {
      fail = false
      throw Error('离线')
    }
    if (cmd.startsWith('panel')) return reply(data)
    if (cmd === 'work catalog') return reply(catalog)
    if (cmd.startsWith('work suite') && failSuite) throw Error('无法读取测试集')
    if (cmd.startsWith('work suite') && catalog.suites.length === 1) return reply({ cases })
    if (cmd.startsWith('work suite'))
      return reply({ cases, audit: { distinct: 1, kinds: 2, issues: [{ id: 'a', reason: 'test' }] } })
    if (cmd === 'work sources')
      return reply({
        scopes: [
          { path: '.', name: 'all' },
          { path: 'project', name: 'one' },
        ],
        archives,
      })
    if (cmd.startsWith('work scan')) {
      archives = ['one', 'old']
      return reply('已扫描\n完成')
    }
    if (cmd.startsWith('work inbox') || cmd.startsWith('work review'))
      return reply({ items, total: items.length, page: Number(cmd.split(' ').at(-1)), pages: 2 })
    if (cmd.startsWith('work trials')) return reply('2')
    if (cmd.startsWith('approve') || cmd.startsWith('merge')) catalog.suites.push(cmd.split(' ')[1])
    if (cmd.startsWith('publish')) catalog.suites.push(cmd.split(' ')[2])
    if (cmd.startsWith('run ')) catalog.reports.push(cmd.split(' ')[2])
    if (cmd === 'demo')
      return reply(
        '有效试验通过率 60.0% → 70.0%\n疑似退化  id  1/1 → 0/1\n  a\n表现改善  id  0/1 → 1/1\n  b\n稳定通过  id  1/1 → 1/1\n  c',
      )
    return reply('已完成\n位置')
  })
  await open()
  await click('诊断结果')
  expect(body.textContent).toContain('登记可信配置')
  await click('纠正记录')
  await click('查看离线示例')
  expect(body.textContent).toContain('60.0%  →  70.0%')
  fail = true
  await click('测试集')
  await click('重新加载')
  await click('去提取纠正记录')
  await click('评测报告')
  expect(body.textContent).toContain('还没有评测报告')
  await click('纠正记录')
  await click('扫描本次会话')
  expect(body.textContent).toContain('没有找到')
  items = [item]
  await click('本次会话')
  const check = (value) => {
    const box = body.all.find((n) => n.type === 'checkbox')
    box.checked = value
    box.onchange?.()
  }
  check(true)
  check(false)
  check(true)
  await click('下一页')
  await click('上一页')
  await click('保存为测试集 · 1')
  expect(body.textContent).toContain('发送前核对')
  const input = (key, v) => {
    const node = find('input', key)
    node.value = v
    node.oninput()
  }
  input('提供方/模型', 'bad name')
  await click('准备实测')
  expect(body.textContent).toContain('请填写')
  input('提供方/模型', 'p/m')
  await click('导出 Benchmark')
  const chooseTwice = find('select', '选择测试集')
  chooseTwice.onchange()
  chooseTwice.onchange()
  await vi.advanceTimersByTimeAsync(0)
  await choose('每例次数', '2')
  await click('准备实测')
  expect(body.textContent).toContain('最多 8 次模型请求')
  expect(execute.mock.calls.some((c) => c[1].startsWith('/regression run '))).toBe(false)
  await click('取消')
  await click('准备实测')
  await click('确认调用模型')
  await click('查看成绩')
  catalog.reports.push('different')
  await click('刷新工作台')
  await choose('候选报告', 'different')
  await choose('基准报告', 'different')
  await click('比较变化')
  expect(body.textContent).toContain('两份不同')
  await choose('基准报告', catalog.reports[0])
  await click('比较变化')
  await click('导出 HTML')
  await click('查看存储位置')
  await click('查看离线示例')
  await click('导出示例看板')
  await click('测试集')
  check(false)
  await click('去重并保存副本')
  expect(body.textContent).toContain('请至少选择')
  await click('去重并保存副本')
  await choose('选择测试集', catalog.suites[0])
  await choose('实测方式', 'different')
  await click('准备实测')
  await click('确认调用模型')
  expect(execute.mock.calls.some((c) => c[1].startsWith('/regression retest '))).toBe(true)
  failSuite = true
  await click('测试集')
  expect(body.textContent).toContain('无法读取测试集')
  failSuite = false
  cases = Array(51).fill({ ...item, files: {} })
  await click('测试集')
  await click('准备实测')
  expect(body.textContent).toContain('最多执行 100')
  await click('纠正记录')
  await click('历史会话')
  await choose('会话目录', 'one')
  items = [item, { ...item, state: 'pending', checks: [] }]
  await click('扫描并归档')
  await choose('历史库', '')
  await choose('历史库', 'one')
  await click('刷新工作台')
  await click('通过')
  await click('拒绝')
  await choose('添加检查规则', '')
  await choose('添加检查规则', 'json')
  await choose('添加检查规则', 'file-equals')
  input('目标文本', 'abc')
  await click('移除此规则')
  await click('保存并重新审核')
  expect(execute.mock.calls.some((c) => c[1].includes('edit ') && c[1].includes('abc'))).toBe(true)
  await click('发布已通过用例')
  expect(body.textContent).toContain('已保存')
})

test('advanced tabs provide file selectors, separate confirmations and native gate results', async () => {
  const { open, body, find, execute, data, click, choose } = setup()
  const files = [
    ['a', 'first'],
    ['b', 'second'],
  ]
  const catalog = {
    home: 'local',
    patches: files,
    runs: files,
    archives: files,
    logs: files,
    benchmarks: files,
    suites: files,
    fixtures: files,
  }
  let fail = false
  const actions = []
  execute.mockImplementation(async (id, line) => {
    const result = async () => {
      if (line.startsWith('/regression panel')) return data
      if (line.endsWith('work catalog')) return { suites: [], reports: [] }
      const input = JSON.parse(decodeURIComponent(line.split(' ')[2]))
      actions.push(input)
      if (fail) {
        fail = false
        throw Error('请刷新')
      }
      if (input.kind === 'catalog') return catalog
      if (input.kind === 'ab' && !input.token) return { token: 'reserved', text: '2 次执行' }
      if (input.kind === 'gate')
        return {
          code: 1,
          gate: {
            checks: [
              { metric: 'task', baseline: 1, candidate: 0, passed: false, note: 'changed' },
              { metric: 'tokens', baseline: null, candidate: null, passed: true },
              ...['count', 'usd', 'ms', 'p'].map((unit) => ({
                unit,
                metric: 'completed trials',
                baseline: 1,
                candidate: 1,
                passed: true,
              })),
            ],
          },
          file: 'result.json',
        }
      if (input.kind === 'regressionGate') return { code: 2, text: '未评分' }
      return { code: 0, profile: 'agent', text: '完成' }
    }
    return { ok: true, value: { result: { text: JSON.stringify(await result()) } } }
  })
  await open()
  fail = true
  await click('A/B 实验')
  expect(body.textContent).toContain('请刷新')
  await click('刷新本地目录')
  await choose('目标档案', '')
  await click('预览执行计划')
  expect(body.textContent).toContain('请填写新档案名')
  const name = find('input', '档案名')
  name.value = 'new'
  name.oninput()
  const affected = find('input', '只测受影响的用例')
  affected.checked = true
  affected.onchange()
  await click('预览执行计划')
  expect(actions.at(-1).affected).toBe(true)
  await click('返回调整')
  await choose('目标档案', 'agent')
  await click('预览执行计划')
  await click('确认执行')
  expect(actions.some((a) => a.token === 'reserved')).toBe(true)
  await click('查看档案')
  await click('A/B 实验')
  await click('检查到期任务')
  await click('导入历史')
  const file = (size) => {
    const el = find('input', '选择历史对照文件')
    el.files = [{ size, text: async () => '{"cases":[]}' }]
    el.onchange()
  }
  file(1000001)
  await click('导入到档案')
  expect(body.textContent).toContain('超过 1 MB')
  file(20)
  await click('导入到档案')
  expect(actions.some((a) => a.comparison)).toBe(true)
  await click('CI 门禁')
  await choose('候选报告', 'b')
  await click('检查门禁')
  expect(body.textContent).toContain('未通过')
  await click('逐例回归门禁')
  await click('检查回归')
  expect(body.textContent).toContain('无法完成')
  await click('数据工具')
  for (const kind of [
    'import',
    'run',
    'fixture',
    'api',
    'reproduce',
    'rejudge',
    'export',
    'compare',
    'report',
    'segments',
    'provenance',
    'leaderboard',
    'dashboard',
  ])
    await choose('选择数据工具', kind)
  const check = body.all.find((e) => e.type === 'checkbox' && e.checked)
  check.checked = false
  check.onchange()
  check.checked = true
  check.onchange()
  catalog.api = true
  await choose('选择数据工具', 'api')
  data.names = []
  await click('诊断结果')
  await click('刷新')
  catalog.benchmarks = []
  catalog.patches = [files[0]]
  await click('新建 A/B 实验')
  expect(body.textContent).toContain('暂无可选文件')
  await click('前往测试集')
  await click('历史趋势')
  await click('导入历史报告')
  expect(body.textContent).toContain('导入到档案')
  data.names = ['agent']
  data.canRun = false
  await click('导入到档案')
  await click('查看档案')
  await click('登记 A/B 配置')
})

test('overview, signals and credibility route through the real panel controls', async () => {
  const { open, execute, data, click, body, choose } = setup()
  const period = {
    turns: 3,
    signals: 1,
    completed: 1,
    recovered: 1,
    alert: true,
    delta: 21,
    timeline: [
      { day: '2026-08-08', turns: 2, signals: 1 },
      { day: '2026-08-09', turns: 0, signals: 0 },
    ],
  }
  const initial = {
    names: [],
    insights: {
      now: 5000,
      spans: { 7: period, 30: period },
      summary: ['summary'],
      labels: { repeat: '重复', tool: '工具' },
      counts: { pending: 1 },
    },
  }
  const quality = {
    verdict: '样本偏少',
    items: [
      { id: 'missing', interval: null },
      { id: 'some', extra: {}, interval: [10, 50] },
    ],
    interval: [0, 100],
  }
  const sample = { skills: ['one', 'two', 'three'].map((name) => ({ name, a: 30, b: 100 })), quality }
  initial.message = '未登记'
  let view = initial
  const sources = {
    scopes: [
      { name: 'all', path: '.' },
      { name: 'dir', path: 'work' },
    ],
    archives: ['auto'],
  }
  const responses = {
    'work sample': sample,
    'work sources': sources,
    'work catalog': { suites: [], reports: [] },
    'work review auto 1': { total: 0, items: [], page: 1, pages: 1 },
    'work suite mine': { cases: [], audit: { issues: [{ id: 'abc', reason: 'warning' }] } },
  }
  execute.mockImplementation(async (_, cmd) => {
    const key = cmd.slice('/regression '.length)
    if (key.startsWith('studio '))
      return {
        ok: true,
        value: {
          result: {
            text: JSON.stringify({ benchmarks: [], patches: [], archives: [], suites: [], runs: [] }),
          },
        },
      }
    if (key.startsWith('work observe enable'))
      Object.assign(initial.insights, { enabled: true, archive: 'auto', path: '.', at: 123 })
    if (key === 'work observe pause') initial.insights.enabled = false
    return { ok: true, value: { result: { text: JSON.stringify(responses[key] || view) } } }
  })
  await open()
  execute.mockRejectedValueOnce(Error('导出失败'))
  await click('保存周报')
  await click('保存周报')
  await choose('统计周期', '30')
  await click('体验离线示例')
  await click('查看逐例证据')
  await click('返回总览')
  initial.message = ''
  await click('退出示例')
  await click('刷新总览')
  await click('设置被动评测')
  await click('选择会话目录')
  await choose('采集范围', 'dir')
  await click('开启本机采集')
  initial.insights.path = 'work'
  await click('立即扫描')
  await click('暂停采集')
  await click('审核候选')
  await click('评测总览')
  await click('检查测试集')
  await click('评测总览')
  await click('导入报告')
  await click('评测总览')
  await click('新建 A/B 实验')
  await click('评测总览')
  const r = data.records[0]
  data.records.push({ ...r, id: 'x', at: 2000 })
  period.alert = false
  data.confirmTrials = 2
  data.insights = initial.insights
  data.detail.reliability = quality
  view = data
  await click('刷新总览')
  period.alert = true
  await click('回到最新')
  await click('查看可信度')
  await click('打开诊断与复测')
  await click('评测总览')
  await click('查看历史趋势')
  await click('评测总览')
  period.alert = false
  await click('刷新总览')
  await click('查看会话')
  await click('开启本机采集')
  await click('暂停采集')
  await click('评测总览')
  data.insights.archive = ''
  data.records = [{ ...r, errors: 1, skills: [] }]
  data.detail = { problem: 'missing' }
  await click('刷新总览')
  await click('可信度')
  expect(body.textContent).toContain('missing')
  data.insights = { problem: 'broken' }
  await click('刷新总览')
  expect(body.textContent).toContain('broken')
})

test('evaluation lab actions, questions, artifact, replay, journal, blind and comparison summaries', async () => {
  const { open, execute, data, click, choose, find, body } = setup()
  data.insights = { now: 2000, spans: { 7: { signals: 1 } }, counts: { pending: 1 }, summary: [] }
  const rows = [
    {
      name: '默认',
      id: 'a',
      wins: 1,
      n: 2,
      ms: 1400,
      cost: 0.1,
      verified: true,
      tools: [['skill', 1]],
      routes: ['test'],
      skills: ['test'],
    },
    {
      name: '精简',
      id: 'b',
      wins: 2,
      n: 2,
      ms: 400,
      cost: null,
      verified: true,
      tools: [],
      skills: [],
      routes: [],
    },
  ]
  const lib = {
    patches: [
      ['a', '默认'],
      ['b', '精简'],
      ['c', '附加'],
      ['d', '其他'],
    ],
    benchmarks: [['file', 'input']],
    reports: [
      ['1', 'R1'],
      ['2', 'R2'],
    ],
    recent: ['1000-4'],
    previous: true,
  }
  const origin = { answer: '', tools: [], seq: 5, files: [], context: true }
  const result = {
    id: '1000-4',
    rows,
    trials: 2,
    title: '优化',
    at: 1000,
    winner: 'b',
    advice: [],
    picks: { quality: 'b' },
    interaction: -12,
    origin,
    effects: [
      {
        name: 'b',
        cases: [
          { id: '1', trial: 1, before: null, after: false },
          { id: '2', trial: 1, before: true, after: true },
        ],
      },
    ],
    qualities: [{ changes: [], losses: 1, gains: 2 }],
    pairs: Array(2).fill({
      prompt: 'task',
      names: ['A', 'B'],
      a: '',
      b: 'yes',
      tools: [[], ['read']],
      diff: [[], ['file']],
    }),
  }
  const plan = {
    title: '回放',
    runs: 4,
    arms: ['A', 'B'],
    origin,
    cost: null,
    estimate: null,
    tasks: [{ id: '1', prompt: 'task' }],
  }
  const verification = { passed: 1, total: 2, checks: [true, false], folder: 'here' }
  const responses = {
    catalog: lib,
    study: result,
    verify: verification,
    plan,
    run: result,
    apply: { applied: '精简' },
    rollback: { applied: '默认' },
    nodes: [['n', '节点']],
    answers: [{ caseId: '1', trial: 1 }],
    blind: { key: 'q', prompt: 'text', left: '1', right: '2' },
    judgePlan: { count: 2, judges: ['model'] },
    judge: {
      calibration: [['model', { valid: 1, same: 1, excluded: 0 }]],
      results: [{ judge: 'model', votes: ['A', 'A'], vote: 'A' }],
      sources: ['a', 'b'],
    },
    suggest: { scene: 'replay', priority: 'fast', ids: ['b'] },
  }
  let archives = ['one', 'two']
  const invocations = []
  execute.mockImplementation(async (_, cmd) => {
    let r = data
    if (cmd.startsWith('/regression studio')) {
      const p = JSON.parse(decodeURIComponent(cmd.split(' ')[2]))
      invocations.push(p)
      r = responses[p.op]
    }
    if (cmd.includes('work sources')) {
      if (!archives) throw Error('unavailable')
      r = { archives }
    }
    return { ok: true, value: { result: { text: JSON.stringify(r) } } }
  })
  const input = (key, v) => {
    const n = find('input', key) || find('textarea', key)
    n.value = v
    n.oninput()
  }
  const upload = async (size) => {
    const n = find('input', '选择产物')
    n.files = [{ size, text: async () => 'hello' }]
    n.onchange()
    await vi.advanceTimersByTimeAsync(0)
  }
  await open()
  await click('产物验证')
  await upload(400000)
  await upload(2)
  input('预期文件内容', 'hello')
  await click('开始验证')
  await choose('验证方式', 'web')
  verification.image = 'image'
  await click('开始验证')
  await choose('验证方式', 'code')
  await click('重置实验')
  await click('智能评测')
  input('评测目标', '回放')
  await click('生成方案')
  await choose('会话范围', 'one')
  await choose('任务来源', 'history')
  await choose('会话范围', 'two')
  await choose('任务来源', 'node')
  await choose('任务来源', 'bench')
  responses.suggest = { scene: 'model', priority: 'fast', ids: [] }
  await click('对比模型')
  responses.suggest = { scene: 'plugin', priority: 'fast', ids: ['b', 'a'] }
  await click('检查插件对编程的影响')
  await click('精简')
  await click('附加')
  await choose('基线配置', 'd')
  const check = find('input', '只选与目标领域匹配的任务')
  check.checked = true
  check.onchange()
  await click('回滚默认配置')
  await click('插件与 Skill')
  await click('历史重放')
  await click('预览执行方案')
  await click('调整方案')
  plan.cost = 0.5
  plan.estimate = 40
  plan.origin.context = false
  await click('预览执行方案')
  await click('确认执行 4 次')
  await click('应用配置')
  await click('回滚配置')
  await click('对回答做盲评')
  await choose('回答来源', '')
  await choose('第一份报告', '2')
  await choose('第二份报告', '1')
  responses.answers = []
  await click('读取配对回答')
  responses.answers = [{ caseId: '1', trial: 1 }]
  await click('读取配对回答')
  await click('随机排列回答')
  await choose('你的判断', '左')
  await click('预览盲评')
  await click('返回调整')
  responses.judgePlan.count = 0
  await click('预览盲评')
  await click('提交并揭晓')
  await click('继续盲评')
  await click('配置优化')
  await choose('实验记录', '1000-4')
  expect(body.textContent).toContain('成功成本')
  await click('重新规划')
  await click('评测总览')
  await click('评测实验室')
  lib.benchmarks = []
  lib.patches = [['a', '默认']]
  lib.recent = []
  lib.reports = []
  lib.previous = false
  await click('盲评校准')
  await click('插件与 Skill')
  await click('历史重放')
  await click('预览执行方案')
  delete plan.origin
  await click('调整方案')
  await click('预览执行方案')
  result.winner = ''
  result.interaction = null
  result.trials = 1
  result.advice = ['review']
  result.origin.answer = 'original'
  result.origin.tools = ['read']
  rows[1].ms = null
  rows[1].tools = [['write', 2]]
  rows[1].routes = ['mock']
  rows[1].skills = ['writing']
  result.qualities[0].changes = ['skill']
  await click('确认执行 4 次')
  data.insights.research = result
  data.names = []
  data.name = ''
  data.current = undefined
  data.records = []
  await click('评测总览')
  await click('刷新总览')
  await click('查看对照报告')
  await click('评测总览')
  result.winner = 'a'
  data.insights.archive = 'history'
  await click('刷新总览')
  await click('评测实验室')
  await click('预览执行方案')
  await click('确认执行 4 次')
  expect(invocations.find((p) => p.op === 'judge')).toBeTruthy()
  result.trials = 2
  lib.recent = ['1000-4']
  delete result.origin
  await click('配置优化')
  await choose('实验记录', '1000-4')
  archives = []
  responses.nodes = []
  await click('智能评测')
  await choose('任务来源', 'history')
  await choose('任务来源', 'node')
  archives = null
  await click('历史重放')
  execute.mockRejectedValueOnce(Error('offline'))
  await click('重置实验')
})

test('Agent center has its own setup, task picker, signed confirmation, reports, filters and rerun', async () => {
  const { open, execute, data, find, body, choose, click } = setup()
  data.insights = { now: 2000, spans: { 7: { signals: 1 } }, counts: { pending: 1 }, summary: [] }
  const t = { id: 'test', name: '提取', ability: '读取', prompt: 'question', checks: ['read'], files: {} }
  const lib = {
    defaultId: 'A',
    patches: ['A', 'B', 'C', 'D', 'E'].map((k) => [k, k]),
    benchmarks: [['x', 'bench']],
    tasks: [t],
    recent: [],
  }
  const plan = { tasks: [t], agents: ['A'], title: 'test', runs: 1, trials: 1, token: 'signed' }
  const sample = { id: 'test', ms: 10, trial: 1, tools: [], diff: [], pass: false, answer: 'output' }
  const a = {
    name: 'A',
    wins: 0,
    failed: 1,
    errors: 1,
    calls: null,
    tokens: null,
    routes: [],
    abilities: [{ name: '读取', n: 0 }],
    samples: [sample, { ...sample, pass: null, problem: 'offline' }],
  }
  const b = {
    ...a,
    name: 'B',
    errors: 0,
    failed: 0,
    calls: 1,
    tokens: 45,
    routes: ['local'],
    abilities: [{ name: '读取', n: 1, passed: 1, rate: 100 }],
    samples: [{ ...sample, pass: true, answer: '', tools: ['read'], diff: ['a'] }],
  }
  const r = {
    id: '1000-a',
    title: '评测',
    at: 1000,
    folder: 'data',
    rows: [a, b],
    trials: 1,
    tasks: [t],
    spec: {},
  }
  const outputs = {
    catalog: lib,
    plan,
    run: r,
    report: r,
    sample: { ...r, folder: undefined, sample: true, rows: [{ ...a, errors: 0 }], trials: 3 },
  }
  execute.mockImplementation(async (_, cmd) => {
    const res = cmd.includes('studio ') ? outputs[JSON.parse(decodeURIComponent(cmd.split(' ')[2])).op] : data
    return { ok: true, value: { result: { text: JSON.stringify(res) } } }
  })
  await open()
  execute.mockRejectedValueOnce(Error('unknown'))
  await click('Agent 评测')
  expect(body.textContent).toContain('unknown')
  await click('刷新 Agent 评测')
  await click('取消全选')
  expect(find('button', '预览 Agent 评测').disabled).toBe(true)
  await click('全选任务')
  await click('A')
  await click('A')
  await click('B')
  await choose('任务集', 'x')
  await choose('每项执行轮数', '2')
  await click('查看示例报告')
  await click('任务明细')
  await click('返回能力概况')
  await click('新建评测')
  await click('预览 Agent 评测')
  await click('返回修改')
  await click('预览 Agent 评测')
  await click('确认执行 1 次')
  expect(body.textContent).toContain('未计入通过率')
  await click('任务明细')
  await choose('筛选任务结果', 'pass')
  expect(body.textContent).toContain('没有符合')
  await choose('查看 Agent', '1')
  expect(body.textContent).toContain('没有回答文本')
  await click('返回能力概况')
  await click('同条件复测')
  await click('返回修改')
  lib.recent = ['1000-a']
  r.rows = [b]
  await click('刷新 Agent 评测')
  await choose('Agent 评测记录', '1000-a')
  expect(body.textContent).toContain('所有轮次通过')
  await choose('Agent 评测记录', '')
  expect(body.textContent).toContain('选择 Agent 配置')
})
