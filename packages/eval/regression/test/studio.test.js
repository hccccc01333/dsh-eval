import { test, expect, vi, afterEach } from 'vitest'
import { mkdtemp, writeFile, readFile, mkdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dispatch } from '../index.js'
import { launcher } from '../src/studio.js'
import { demo } from '../src/demo.js'
import { save } from '../src/common.js'

afterEach(() => vi.unstubAllEnvs())
test('desktop resolves the host CLI from its install anchor outside the plugin tree', async () => {
  const root = await mkdtemp(join(tmpdir(), 'desktop host-'))
  const pkg = join(root, 'node_modules', '@deepseek-ai', 'dsh')
  const anchor = join(root, 'package.json')
  const ctx = { get: (name) => name === 'profileContext' && { installAnchor: anchor } }
  const host = { ctx, config: {} }
  const fallback = launcher({ ctx: {}, config: {} })
  expect(launcher(host)).toEqual(fallback)
  await mkdir(join(pkg, 'lib'), { recursive: true })
  await writeFile(join(pkg, 'package.json'), JSON.stringify({ exports: { '.': './index.js' } }))
  expect(launcher(host)).toEqual(fallback)
  const otherRoot = await mkdtemp(join(tmpdir(), 'host with CLI-'))
  const cli = join(otherRoot, 'node_modules', '@deepseek-ai', 'dsh', 'lib')
  await mkdir(cli, { recursive: true })
  await writeFile(join(cli, 'bin.js'), '')
  const desktop = { get: () => ({ installAnchor: join(otherRoot, 'package.json') }) }
  // Node 22 may preserve the Windows short name in TEMP (RUNNER~1).
  // Compare the resolved files on both sides, keeping the argv check exact.
  const checkCli = async () => {
    const [node, script, ...args] = launcher({ ctx: desktop, config: {} })
    expect([node, ...args]).toEqual([process.execPath])
    expect(await realpath(script)).toBe(await realpath(join(cli, 'bin.js')))
  }
  await checkCli()
  expect(launcher({ ctx: desktop, config: { studioLauncher: ['custom'] } })).toEqual(['custom'])
  expect(() => launcher({ ctx: { get: () => ({ installAnchor: 'relative' }) }, config: {} })).toThrow()
  const scope = join(root, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai')
  vi.stubEnv('ELECTRON_RUN_AS_NODE', '1')
  const packaged = { get: () => ({ installAnchor: join(scope, 'dsh', 'package.json') }) }
  expect(launcher({ ctx: packaged, config: {} })).toEqual([
    process.execPath, '--expose-internals', join(scope, 'dsh-desktop-host', 'lib', 'cli.js'),
  ])
  await checkCli()
})

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'studio-'))
  const host = {
    stateDir: root,
    studioLauncher: [
      process.execPath,
      fileURLToPath(new URL('../../tests/fixtures/ab-dsh.mjs', import.meta.url)),
    ],
  }
  const call = async (kind, options = {}, config = host) =>
    JSON.parse(
      await dispatch({ get: () => undefined }, config, {
        agent: { session: { id: 'demo' } },
        rawInput: 'studio ' + encodeURIComponent(JSON.stringify({ kind, ...options })),
      }),
    )
  const confirm = async (kind, options = {}) => {
    const { token } = await call(kind, options)
    expect(token).toBeTruthy()
    return call(kind, { ...options, token })
  }
  const { home } = await call('catalog')
  const bench = {
    name: 'suite',
    model: 'local',
    cases: [
      {
        id: 'one',
        prompt: 'hello',
        expected: { behavior: { checks: [{ kind: 'exact', value: 'alpha' }], files: {} } },
      },
    ],
  }
  await save(join(root, 'library/benchmarks/test.json'), bench)
  await writeFile(join(home, 'patches', 'left.yml'), 'alpha')
  await writeFile(join(home, 'patches', 'right.yml'), 'beta')
  await mkdir(join(root, 'runs', 'another', 'partial'), { recursive: true })
  const { before, after, suite } = await demo()
  await save(join(root, 'library/suites/test.json'), suite)
  await save(join(root, 'library/runs/baseline-reference.json'), before)
  await save(join(root, 'library/runs/base.json'), before)
  await save(join(root, 'library/runs/candidate.json'), after)
  await save(
    join(home, 'fixtures', 'example.json'),
    JSON.parse(await readFile(new URL('../examples/before.json', import.meta.url), 'utf8')),
  )
  await writeFile(
    join(home, 'logs', 'trace.jsonl'),
    [
      '{"timestamp":"2026-08-14T00:00:00Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Hi"}]}}',
      '{"timestamp":"2026-08-14T00:00:01Z","type":"response_item","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"Hello"}]}}',
    ].join('\n'),
  )
  for (const file of [
    'studio/logs/ignore.txt',
    'studio/archives/file.txt',
    'runs/another/readme',
    'runs/readme',
  ])
    await writeFile(join(root, file), 'ignored')
  const cat = await call('catalog')
  const id = (key, label) => cat[key].find((v) => v[1].includes(label))[0]
  const benchmark = cat.benchmarks[0][0]
  const ab = { benchmark, a: id('patches', 'left'), b: id('patches', 'right'), name: 'daily' }
  const pair = { base: id('runs', 'base'), run: id('runs', 'candidate') }
  return { call, confirm, cat, id, home, root, ab, benchmark, pair, bench, host }
}
test('registers an A/B plan with the real runner and imports immutable history without executing it', async () => {
  const { call, confirm, cat, home, ab, root } = await setup()
  const preset = { ...ab, a: cat.patches[0][0], b: cat.patches[1][0] }
  expect((await call('ab', preset)).text).toContain('次执行')
  await expect(call('ab', { ...preset, daily: 1 })).rejects.toThrow('上限不足')
  await expect(call('ab', { ...ab, b: ab.a })).rejects.toThrow('相同')
  const { token } = await call('ab', ab)
  await writeFile(join(home, 'patches', 'right.yml'), 'changed')
  await expect(call('ab', { ...ab, token })).rejects.toThrow('已变化')
  const result = await confirm('ab', ab)
  expect(result.profile).toBe('daily')
  expect(result.code).toBe(0)
  const after = await call('catalog')
  expect(after.archives.length).toBe(1)
  expect((await call('archive', { archive: after.archives[0][0], name: 'old' })).profile).toBe('old')
  const comparison = await readFile(join(result.file, '..', 'comparison.json'), 'utf8')
  expect((await call('archive', { comparison, name: 'upload' })).code).toBe(0)
  await expect(call('archive', { comparison: '{}' })).rejects.toThrow('comparison.json')
  await expect(call('tick', { name: 'old' })).rejects.toThrow('登记')
  expect((await confirm('tick', { name: 'daily' })).code).toBe(0)
  expect(JSON.parse(await readFile(join(root, 'profiles/daily.json'), 'utf8')).used).toBe(2)
})
test('applies the CLI gates and exporters to catalog entries and rejects arbitrary paths and commands', async () => {
  const { call, confirm, cat, pair, benchmark, root, home, bench, host } = await setup()
  await expect(call('shell')).rejects.toThrow('未知')
  await expect(call('report', { run: '../secret' })).rejects.toThrow('请选择')
  await expect(call('gate', { ...pair, maxDrop: 101 })).rejects.toThrow('范围')
  await expect(call('gate', { ...pair, base: pair.run })).rejects.toThrow('不同')
  const gate = await call('gate', { ...pair, maxDrop: 5, maxSegmentDrop: '', maxCostIncrease: 1 })
  expect(gate.gate.maxDrop).toBe(0.05)
  expect(JSON.parse(await readFile(gate.file, 'utf8')).passed).toBe(gate.code === 0)
  expect((await call('regressionGate', pair)).code).toBe(1)
  for (const kind of ['compare', 'report', 'segments', 'export', 'leaderboard', 'dashboard', 'validate']) {
    const r = await call(kind, {
      ...pair,
      benchmark,
      runs: Object.values(pair),
      strict: kind === 'dashboard',
      brief: true,
    })
    expect((await readFile(r.file, 'utf8')).length).toBeGreaterThan(5)
  }
  expect((await call('report', pair, { stateDir: root })).code).toBe(0)
  const entry = process.argv[1]
  try {
    process.argv[1] = join(root, '@deepseek-ai', 'dsh', 'lib', 'bin.js')
    expect((await call('report', pair, { stateDir: root })).code).toBe(0)
  } finally {
    process.argv[1] = entry
  }
  const now = Date.now()
  await call('run', { benchmark })
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 600000)
  try {
    await call('run', { benchmark })
  } finally {
    clock.mockRestore()
  }
  expect((await call('import', { format: 'codex', log: cat.logs[0][0] })).code).toBe(0)
  const suite = cat.suites[0][0]
  expect((await call('fixture', { suite, fixture: cat.fixtures[0][0] })).code).toBe(0)
  await save(join(home, 'fixtures', 'missing.json'), {})
  const broken = await call('fixture', {
    suite,
    fixture: (await call('catalog')).fixtures.find((x) => x[1] === 'missing.json')[0],
  })
  expect(broken.code).toBe(2)
  const dup = await readFile(join(root, 'library/runs/base.json'), 'utf8')
  await writeFile(join(home, 'runs', 'copy.json'), dup)
  const lookup = async (name) => (await call('catalog')).runs.find((v) => v[1] === name)[0]
  expect((await call('regressionGate', { base: pair.base, run: await lookup('copy.json') })).code).toBe(0)
  expect(
    (await call('regressionGate', { base: pair.base, run: await lookup(broken.file.split(/[\\/]/).at(-1)) }))
      .code,
  ).toBe(2)
  vi.stubEnv('REGRESSION_API_URL', '')
  await expect(confirm('api', { suite, model: 'm' })).rejects.toThrow('REGRESSION_API_URL')
  await expect(confirm('rejudge', { ...pair, judge: 'p/m' })).rejects.toThrow('no LLM')
  await expect(call('rejudge', { ...pair, judge: 'x', onlyMissing: true })).rejects.toThrow('裁判')
  expect((await call('rejudge', pair)).token).toBeTruthy()
  expect((await call('reproduce', { ...pair, benchmark })).token).toBeTruthy()
  const r = await confirm('run', { benchmark, concurrency: 1 })
  const run = (await call('catalog')).runs.find((v) => v[1].includes('run-'))[0]
  expect((await call('provenance', { run, benchmark })).code).toBe(0)
  await confirm('reproduce', { run, benchmark })
  const raw = JSON.parse(await readFile(r.file, 'utf8'))
  raw.benchmarkOverrides.profile = 'headless'
  await save(join(home, 'runs', 'profile.json'), raw)
  expect((await call('reproduce', { run: await lookup('profile.json'), benchmark })).token).toBeTruthy()
  raw.benchmarkOverrides.dshCommand = ['other']
  await save(join(home, 'runs', 'unexpected.json'), raw)
  await expect(
    call('reproduce', {
      run: (await call('catalog')).runs.find((v) => v[1] === 'unexpected.json')[0],
      benchmark,
    }),
  ).rejects.toThrow('启动器')
  await save(join(home, 'benchmarks', 'bad.json'), { ...bench, command: ['other'] })
  await expect(
    call('run', { benchmark: (await call('catalog')).benchmarks.find((v) => v[1] === 'bad.json')[0] }),
  ).rejects.toThrow('标准')
  await expect(call('run', { benchmark, token: 'fake' })).rejects.toThrow('过期')
  const second = await mkdtemp(join(tmpdir(), 'studio-bad-'))
  await writeFile(join(second, 'runs'), 'file')
  await expect(call('catalog', {}, { stateDir: second })).rejects.toThrow()
  await writeFile(join(root, 'library', 'bad'), 'file')
  await expect(call('catalog', {}, { ...host, stateDir: join(root, 'library', 'bad') })).rejects.toThrow()
})

test('lab plans trusted trials, compares behavior, runs a second configuration, applies and rolls back', async () => {
  const { call, ab, root, home } = await setup()
  const lab = (op, params = {}) => call('lab', { op, ...params })
  const cat = await lab('catalog')
  const p = {
    goal: '比较写作 Skill',
    source: 'bench',
    benchmark: ab.benchmark,
    trials: 2,
    budget: 12,
    base: ab.a,
    ids: [ab.b],
  }
  const first = await lab('plan', p)
  expect(first.runs).toBe(4)
  await expect(lab('run', { ...p, token: 'x' })).rejects.toThrow('过期')
  const res = await lab('run', { ...p, token: first.token })
  expect(res.rows.map((x) => x.rate)).toEqual([100, 0])
  expect(res.effects[0].cases[0].before).toBe(true)
  expect((await lab('study', { study: res.id })).winner).toBe(ab.a)
  await expect(lab('run', { ...p, token: first.token })).rejects.toThrow('过期')
  const accept = { study: res.id, id: ab.a, revision: cat.revision }
  await expect(lab('apply', { ...accept, id: ab.b })).rejects.toThrow('通过')
  await lab('apply', accept)
  await expect(lab('apply', accept)).rejects.toThrow('刷新')
  const cat2 = await lab('catalog')
  expect(cat2.current).toBe(ab.a)
  expect((await call('catalog')).patches[0][0]).toBe(ab.a)
  expect((await lab('plan', { ...p, base: undefined })).estimate).toBeGreaterThan(0)
  await lab('rollback', { revision: cat2.revision })
  expect((await lab('catalog')).current).toBeUndefined()
  const panel = JSON.parse(
    await dispatch({}, { stateDir: root }, { agent: { session: { id: 's' } }, rawInput: 'panel show' }),
  )
  expect(panel.insights.research.id).toBe(res.id)
  const items = await lab('answers', { study: res.id })
  expect(items).toHaveLength(2)
  expect(items[0]).not.toHaveProperty('a')
  const question = await lab('blind', { study: res.id, index: 0 })
  expect([question.left, question.right].sort()).toEqual(['alpha', 'beta'])
  const vote = { key: question.key, human: '左', judges: '', rubric: '标准' }
  expect((await lab('judgePlan', vote)).count).toBe(0)
  expect((await lab('judge', vote)).verdict).toBe('仅人工评审')
  await expect(lab('judge', vote)).rejects.toThrow('过期')
  const c = cat.patches.map((x) => x[0])
  const multi = { ...p, base: c[0], ids: [c[1], c[2]], combine: true }
  expect((await lab('plan', multi)).arms.length).toBe(4)
  await expect(lab('plan', { ...p, budget: 1 })).rejects.toThrow('额度不足')
  await expect(lab('plan', { ...p, match: true })).rejects.toThrow('没有匹配')
  expect((await lab('plan', { ...p, goal: '推荐最稳定配置', ids: [], base: c[0] })).priority).toBe('steady')
  expect(
    (await lab('plan', { ...p, goal: '模型对比', models: 'local/model1 local/model2' })).arms,
  ).toHaveLength(2)
  await expect(lab('plan', { ...p, models: 'nope' })).rejects.toThrow('模型')
  expect((await lab('verify', { source: 'a', expected: 'b', type: 'file' })).passed).toBe(0)
  await writeFile(join(home, 'patches', 'left.yml'), 'updated')
  await expect(lab('apply', { ...accept, revision: (await lab('catalog')).revision })).rejects.toThrow('变化')
})
test('node replay with restored prior dialogue never includes future replies and checks the plan', async () => {
  const { root, pair } = await setup()
  const snapshotEvents = () =>
    ['早先背景', '只返回 JSON', '未公开的后续'].map((content, seq) => ({
      type: 'user/message',
      seq,
      data: { source: { kind: 'user' }, content },
    }))
  const lab = async (op, input = {}) =>
    JSON.parse(
      await dispatch(
        {},
        { stateDir: root },
        {
          agent: { session: { id: 'chat', snapshotEvents } },
          rawInput: 'studio ' + encodeURIComponent(JSON.stringify({ kind: 'lab', op, ...input })),
        },
      ),
    )
  const options = await lab('nodes')
  const plan = await lab('plan', {
    goal: '回放历史',
    source: 'node',
    node: options[1][0],
    context: true,
    trials: 1,
    budget: 6,
  })
  expect(plan.tasks[0].prompt).toContain('早先背景')
  expect(plan.tasks[0].prompt).not.toContain('后续')
  expect(plan.origin.context).toBe(true)
  const reports = { a: pair.base, b: pair.run }
  expect((await lab('answers', reports)).length).toBeGreaterThan(0)
  expect((await lab('blind', { ...reports, index: 0 })).left).toBeTruthy()
})

test('lab prices actual model usage, verifies routes, isolates drift and saves a combined default', async () => {
  const { call, root, bench, benchmark } = await setup()
  const lab = (op, p = {}) => call('lab', { op, ...p })
  const cat = await lab('catalog')
  await expect(lab('rollback', { revision: cat.revision })).rejects.toThrow('尚无')
  expect((await lab('suggest', { goal: '检查 left 插件' })).ids).toEqual([
    cat.patches.find(([, n]) => n === 'left.yml')[0],
  ])
  const [base, one, two] = cat.patches.map(([id]) => id)
  const p = {
    goal: '插件',
    source: 'bench',
    benchmark,
    trials: 2,
    budget: 12,
    base,
    ids: [one, two],
    combine: true,
  }
  const path = join(root, 'library/benchmarks/test.json')
  const update = async (prompt) => {
    bench.cases[0].prompt = prompt
    await writeFile(path, JSON.stringify(bench))
  }
  const run = async (params) => lab('run', { ...params, token: (await lab('plan', params)).token })
  await expect(lab('plan', { ...p, ids: [], goal: '模型' })).rejects.toThrow('请指定')
  bench.pricing = {
    'deepseek-chat': {
      inputUsdPerMTokens: 1,
      cacheReadUsdPerMTokens: 1,
      cacheWriteUsdPerMTokens: 1,
      outputUsdPerMTokens: 2,
    },
  }
  bench.cases[0].tags = ['ability:dev']
  await update('lab-usage')
  const now = vi.spyOn(Date, 'now').mockReturnValue(1)
  try {
    await lab('plan', p)
  } finally {
    now.mockRestore()
  }
  const r = await run(p)
  expect(r.rows[0].cost).toBeGreaterThan(0)
  expect((await lab('plan', p)).cost).toBeGreaterThan(0)
  expect(r.rows[3].wins).toBe(2)
  await lab('apply', { study: r.id, id: r.rows[3].id, revision: cat.revision })
  const cat2 = await lab('catalog')
  expect(cat2.current).toBeTruthy()
  await lab('rollback', { revision: cat2.revision })
  await update('lab-drift')
  const drift = await run({ ...p, trials: 1 })
  expect(drift.interaction).toBeNull()
  expect(drift.winner).toBeUndefined()
  const models = { ...p, trials: 1, models: 'deepseek-official/deepseek-chat test/another' }
  const mismatch = await run(models)
  expect(mismatch.rows.map((r) => r.verified)).toEqual([true, false])
  expect(mismatch.picks).toEqual({})
  await update('missing')
  expect((await run(models)).rows[0].tokens).toBeNull()
  const first = bench.cases[0]
  bench.cases.push({ ...first, id: '2', tags: ['ability:writing'] }, { ...first, id: '3' })
  await update('代码')
  expect((await lab('plan', { ...p, budget: 36 })).selected).toBe(3)
  expect((await lab('plan', p)).selected).toBe(1)
})

test('Agent center runs single and paired real children, isolates the example and invalidates changed reruns', async () => {
  const { call, root, ab, benchmark, bench } = await setup()
  const agent = (op, p = {}) => call('agent', { op, ...p })
  const cat = await agent('catalog')
  expect(cat.tasks.length).toBe(6)
  expect((await agent('sample')).rows[0].wins).toBe(14)
  expect((await agent('catalog')).recent).toEqual([])
  const basic = { agents: [ab.a], ids: cat.tasks.map((t) => t.id), benchmark: '', trials: 1 }
  const run = async (spec) => agent('run', { ...spec, token: (await agent('plan', spec)).token })
  const time = vi.spyOn(Date, 'now').mockReturnValue(1)
  try {
    await agent('plan', basic)
    await agent('plan', basic)
  } finally {
    time.mockRestore()
  }
  const p = await agent('plan', basic)
  expect(p.runs).toBe(6)
  await expect(agent('run', { ...basic, trials: 2, token: p.token })).rejects.toThrow('过期')
  const r = await agent('run', { ...basic, token: p.token })
  expect(r.rows[0].completed).toBe(6)
  expect(r.rows[0].failed).toBe(6)
  expect(r.rows[0].samples[0].answer).toBe('alpha')
  await expect(agent('run', { ...basic, token: p.token })).rejects.toThrow('过期')
  expect((await agent('catalog')).recent).toEqual([r.id])
  expect(await agent('report', { id: r.id })).toEqual(r)
  await expect(agent('report', { id: '../x' })).rejects.toThrow()
  const pair = { agents: [ab.a, ab.b], benchmark, trials: 2 }
  const data = await run(pair)
  expect(data.rows.map((a) => a.rate)).toEqual([100, 0])
  expect((await agent('plan', { ...data.spec, replay: data.id })).runs).toBe(4)
  await expect(agent('plan', { ...basic, agents: [ab.a, ab.a] })).rejects.toThrow('不同')
  await expect(agent('plan', { ...basic, ids: [] })).rejects.toThrow('任务')
  await expect(
    agent('plan', { ...basic, trials: 5, agents: cat.patches.slice(0, 4).map(([id]) => id) }),
  ).rejects.toThrow('100')
  bench.cases[0].prompt = 'missing'
  await writeFile(join(root, 'library/benchmarks/test.json'), JSON.stringify(bench))
  await expect(agent('plan', { ...data.spec, replay: data.id })).rejects.toThrow('变化')
  const err = await run({ ...pair, agents: [ab.a], trials: 1 })
  expect(err.rows[0]).toMatchObject({ rate: null, completed: 0, errors: 1, calls: null })
  expect(err.rows[0].samples[0].problem).toBeTruthy()
})

test('Agent read proof ties a successful result to the requested file and call', async () => {
  const { readConfirmed, requireRead } = await import('../src/agent-trials.js')
  const call = {
    type: 'tool/call',
    data: { name: 'read', arguments: '{"file_path":"./a.txt"}', callId: 'a' },
  }
  const ok = { type: 'tool/result', data: { message: { toolCallId: 'a', isError: false } } }
  const verify = (...events) => readConfirmed({ events }, 'workspace', 'a.txt')
  expect(verify(call, ok)).toBe(true)
  expect(requireRead({}, { events: [] }, 'workspace', 'a.txt')).toBe('')
  const trial = { grade: { taskSuccess: true } }
  expect(requireRead(trial, { events: [call, ok] }, 'workspace', 'a.txt')).toBe('')
  expect(trial.grade.taskSuccess).toBe(true)
  expect(requireRead(trial, { events: [] }, 'workspace', 'a.txt')).toContain('没有成功读取')
  expect(trial.grade.taskSuccess).toBe(false)
  expect(verify(call, { type: 'tool/result', data: { message: { toolCallId: 'a', isError: true } } })).toBe(
    false,
  )
  expect(verify({ type: call.type, data: { ...call.data, arguments: '{"file_path":"../a.txt"}' } }, ok)).toBe(
    false,
  )
  expect(verify({ type: call.type, data: { ...call.data, arguments: 'broken' } }, ok)).toBe(false)
})
