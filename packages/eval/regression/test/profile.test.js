import { createHash } from 'node:crypto'
import { test, expect, vi, afterEach } from 'vitest'
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { executeEval } from '../../src/index.ts'
import { apply, dispatch } from '../index.js'
import { profileCommand, panelCommand, startMonitor } from '../src/profile.js'
import { runRegression } from '../command.js'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})
const read = async (file) => JSON.parse(await readFile(file, 'utf8'))
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'eval-archive-'))
  vi.stubEnv('DSH_REGRESSION_HOME', root)
  const a = join(root, 'base.yml'),
    b = join(root, 'candidate.yml')
  const benchmarkPath = join(root, 'suite.json')
  const suite = {
    name: 'test',
    model: 'local',
    cases: [
      {
        id: 'exact',
        tags: ['ability:规范', 'ability:格式'],
        prompt: 'hello',
        expected: { behavior: { files: {}, checks: [{ kind: 'exact', value: 'alpha' }] } },
      },
    ],
  }
  await writeFile(a, 'alpha')
  await writeFile(b, 'beta')
  await writeFile(benchmarkPath, JSON.stringify(suite))
  const script = fileURLToPath(new URL('../../tests/fixtures/ab-dsh.mjs', import.meta.url))
  const args = {
    kind: 'ab',
    a,
    b,
    benchmarkPath,
    out: join(root, 'old'),
    track: 'main',
    daily: 12,
    trials: 1,
    seed: 42,
    dsh: "'" + process.execPath + "' '" + script + "'",
  }
  let text = ''
  const io = { stdout: { write: (s) => (text += s) }, stderr: { write: (s) => (text += s) } }
  const run = (opts = {}) => executeEval({ ...args, ...opts }, io)
  const cli = async (...opts) => JSON.parse(await profileCommand(root, opts, {}))
  const panel = async (...opts) =>
    JSON.parse(
      await dispatch(
        {},
        { stateDir: root },
        { agent: { session: { id: 'chat' } }, rawInput: 'panel ' + opts.join(' ') },
      ),
    )
  return { root, run, io, text: () => text, cli, panel, args, suite }
}
test('tracks real A/B scores and immutable evidence, rejects untrusted registrations and altered history', async () => {
  const { root, run, io, text, cli, panel, args } = await setup()
  expect(await panel()).toMatchObject({ names: [], insights: { enabled: false } })
  expect(await run({ track: undefined })).toBe(1)
  expect(await run({ track: '../escape' })).toBe(1)
  expect(await run({ daily: 1 })).toBe(1)
  expect(await run({ gate: true })).toBe(1)
  const first = await panel()
  expect(first).toMatchObject({
    used: 2,
    maximum: 2,
    canRun: true,
    stats: { count: 1, delta: null },
    records: [{ regressed: 1, a: 100, b: 0 }],
    abilities: [{ name: '规范' }, { name: '格式' }],
  })
  expect(JSON.stringify(first)).not.toContain(args.dsh)
  expect(await runRegression(['profile', 'show', 'main'], io)).toBe(0)
  expect(text()).toContain('exact')
  const imported = await cli('import', 'read', args.out)
  expect(imported.canRun).toBe(false)
  expect((await cli('tick', 'read')).used).toBe(0)
  expect((await cli('import', 'read', args.out)).records).toHaveLength(1)
  await expect(cli('rerun', 'read')).rejects.toThrow('只读')
  await expect(panel('set', 'read', imported.revision, 'interval', 1, 10)).rejects.toThrow('只读')
  await expect(panel('show', 'read', 'oops')).rejects.toThrow('记录')
  await expect(panel('rerun', 'main', 'bad')).rejects.toThrow('刷新')
  await expect(panel('rerun', 'main', first.revision, 'extra')).rejects.toThrow('额外')
  await expect(panel('foo', 'main', first.revision)).rejects.toThrow('未知')
  const file = join(args.out, 'comparison.json'),
    data = await read(file)
  data.cases[0].b[0].pass = true
  await writeFile(file, JSON.stringify(data))
  expect((await panel('show', 'read')).detail.problem).toContain('变更')
  await expect(cli('import', 'bad', args.out)).rejects.toThrow('不一致')
  data.cases[0].b = []
  await writeFile(file, JSON.stringify(data))
  await expect(cli('import', 'bad', args.out)).rejects.toThrow('不完整')
  expect(await panelCommand(root, [])).toContain('main')
})
test('rerun, daily reservation, stale clicks, change trigger, pause, timer, cohort isolation and UTC rollover', async () => {
  const { root, run, cli, panel, args } = await setup()
  expect(await run()).toBe(0)
  const file = join(root, 'profiles', 'main.json')
  const show = () => panel('show', 'main')
  const age = async (extra) => {
    const s = await read(file)
    await writeFile(file, JSON.stringify({ ...s, lastAt: 0, ...extra }))
  }
  const first = await show()
  const running = panel('rerun', 'main', first.revision)
  await vi.waitFor(async () => expect((await show()).busy).toBe(true))
  await expect(cli('rerun', 'main')).rejects.toThrow('正在执行')
  await running
  await vi.waitFor(async () => expect((await show()).busy).toBe(false), { timeout: 15000 })
  const second = await show()
  expect(second).toMatchObject({ stats: { count: 2, delta: 0 }, used: 4 })
  await expect(panel('rerun', 'main', first.revision)).rejects.toThrow('更新')
  await expect(panel('pause', 'main', first.revision)).rejects.toThrow('更新')
  expect((await cli('tick', 'main')).records).toHaveLength(2)
  await expect(cli('set', 'main', 'change', 0, 3)).rejects.toThrow('间隔')
  await expect(cli('set', 'main', 'change', 1, 0)).rejects.toThrow('上限')
  await cli('set', 'main', 'change', 1, 5)
  await expect(cli('rerun', 'main')).rejects.toThrow('额度')
  await age()
  expect((await cli('tick', 'main')).used).toBe(4)
  const paused = await panel('pause', 'main', (await show()).revision)
  await writeFile(args.b, 'alpha')
  expect((await cli('tick', 'main')).used).toBe(4)
  await panel('resume', 'main', paused.revision)
  await expect(cli('tick', 'main')).rejects.toThrow('额度')
  const set = await panel('set', 'main', (await show()).revision, 'change', 1, 10)
  expect(set.policy.daily).toBe(10)
  await age()
  const third = await cli('tick', 'main')
  expect(third).toMatchObject({ used: 6, stats: { count: 3, delta: 100, min: 0, max: 100 } })
  expect((await panel('show', 'main', first.current)).detail.cases[0].status).toBe('regressed')
  await cli('set', 'main', 'interval', 1, 10)
  expect((await cli('tick', 'main')).used).toBe(6)
  await age({ day: '1999-04-01' })
  const stop = startMonitor(root)
  await vi.waitFor(async () => expect((await show()).records).toHaveLength(4), { timeout: 15000 })
  stop()
  await vi.waitFor(async () => expect((await show()).busy).toBe(false))
  expect((await show()).used).toBe(2)
  expect(await run({ out: join(root, 'new'), seed: 100 })).toBe(0)
  expect((await show()).stats.count).toBe(1)
  await writeFile(args.b, 'beta')
  await expect(cli('rerun', 'main')).rejects.toThrow('候选')
  await writeFile(args.a, 'missing')
  await expect(cli('rerun', 'main')).rejects.toThrow('基线')
  await age()
  const warn = vi.fn(),
    halt = startMonitor(root, warn)
  await vi.waitFor(() => expect(warn).toHaveBeenCalled())
  halt()
})
test('charges actual probe volume and excludes infrastructure errors', async () => {
  const { root, run, cli, args, suite } = await setup()
  await writeFile(args.a, '[{"id":"tool-write","disabled":false}]')
  await writeFile(args.b, '[{"id":"tool-write","disabled":true}]')
  expect(await run({ diagnose: true, trials: 2 })).toBe(0)
  const x = await cli()
  expect(x.detail.cases[0].notes[0]).toMatchObject({ status: 'reproduced', control: 2, probe: 0 })
  expect(x.used).toBe(8)
  suite.cases[0].prompt = 'error'
  await writeFile(args.benchmarkPath, JSON.stringify(suite))
  expect(await run({ out: join(root, 'bad'), diagnose: true, daily: 20 })).toBe(2)
  expect(await cli()).toMatchObject({ stats: { count: 0 }, used: 10, maximum: 4 })
  const old = await read(join(args.out, 'comparison.json'))
  delete old.createdAt
  delete old.model
  delete old.cases[0].abilities
  const folder = join(root, 'legacy')
  await mkdir(folder)
  const improved = structuredClone(old)
  improved.createdAt = Date.now()
  const row = improved.cases[0]
  row.abilities = ['exact']
  ;[row.a, row.b] = [row.b, row.a]
  row.status = 'improved'
  improved.diagnosis = []
  await writeFile(join(folder, 'comparison.json'), JSON.stringify(improved))
  expect((await cli('import', 'better', folder)).abilities[0].name).toBe('精确回复')
  await writeFile(join(folder, 'comparison.json'), JSON.stringify(old))
  await writeFile(join(folder, 'b.json'), JSON.stringify({ createdAt: Date.now() }))
  expect((await cli('import', 'legacy', folder)).abilities[0].name).toBe('exact')
})

test('monitor lifecycle, interrupted reservation and competing processes', async () => {
  const { root, cli, args } = await setup()
  const profiles = join(root, 'profiles')
  await mkdir(profiles)
  const file = join(profiles, 'main.json')
  const state = {
    version: 1,
    records: [],
    message: '执行中',
    recipe: args,
    day: '2001-03-04',
    policy: { mode: 'change', minutes: 1, daily: 100, paused: true },
    lastAt: 1,
  }
  await writeFile(file, JSON.stringify(state))
  expect((await cli()).message).toContain('中断')
  const lock = file + '.busy'
  await writeFile(lock, JSON.stringify({ pid: process.pid }))
  expect((await cli()).busy).toBe(true)
  await expect(cli('pause', 'main')).rejects.toThrow('正在执行')
  const kill = vi.spyOn(process, 'kill').mockImplementation(() => {
    throw Object.assign(Error('dead'), { code: 'ESRCH' })
  })
  await cli('resume', 'main')
  kill.mockRestore()
  const fail = vi.fn()
  const timer = vi.spyOn(globalThis, 'setInterval')
  const close = startMonitor(root, fail)
  timer.mock.calls.at(-1)[0]()
  close()
  timer.mockRestore()
  await writeFile(file, 'broken')
  await expect(cli('show', 'main')).rejects.toThrow('JSON')
  const stop = startMonitor('bad\0path', fail)
  await vi.waitFor(() => expect(fail).toHaveBeenCalled())
  stop()
  const sig = vi.spyOn(process, 'once').mockImplementationOnce((event, cb) => {
    expect(event).toBe('SIGINT')
    cb()
    return process
  })
  expect(await profileCommand(root, ['watch'], {})).toContain('已停止')
  sig.mockRestore()
})
test('scheduled checks skip unchanged inputs and report unreadable candidate patches', async () => {
  const { root, args } = await setup()
  const profiles = join(root, 'profiles')
  await mkdir(profiles)
  const file = join(profiles, 'main.json')
  const state = {
    version: 1,
    records: [],
    recipe: { ...args, b: join(root, 'missing') },
    policy: { mode: 'change', minutes: 1, daily: 100, paused: false },
    lastAt: 1,
  }
  await writeFile(file, JSON.stringify(state))
  const warn = vi.fn()
  const stop = startMonitor(root, warn)
  await vi.waitFor(() => expect(warn).toHaveBeenCalled())
  stop()
  state.recipe.b = args.b
  state.patch = createHash('sha256').update('beta').digest('hex')
  await writeFile(file, JSON.stringify(state))
  const unchanged = startMonitor(root, warn)
  await new Promise((r) => setTimeout(r, 750))
  unchanged()
  expect(warn).toHaveBeenCalledTimes(1)
  state.policy.mode = 'manual'
  await writeFile(file, JSON.stringify(state))
  const done = startMonitor(root, warn)
  await new Promise((r) => setTimeout(r, 50))
  done()
})

test('chat monitor is scoped to the host lifecycle and respects a custom archive root', async () => {
  const { root } = await setup()
  const dispose = []
  const ctx = { commands: { register: vi.fn() }, effect: (init) => dispose.push(init()) }
  apply(ctx)
  apply(ctx, { stateDir: join(root, 'custom') })
  expect(dispose).toHaveLength(2)
  for (const stop of dispose) stop()
})

test('targeted paired repeats use fresh seeds, preserve primary outcomes and reserve the full budget', async () => {
  const { run, panel, args, cli } = await setup()
  expect(await run({ confirmTrials: 11 })).toBe(1)
  expect(await run({ confirmTrials: 2, daily: 5 })).toBe(1)
  expect(await run({ confirmTrials: 2 })).toBe(0)
  const view = await panel()
  expect(view).toMatchObject({
    used: 6,
    maximum: 6,
    confirmTrials: 2,
    detail: { reliability: { n: 1, repeated: 1, reviewed: 1 } },
  })
  const file = join(args.out, 'comparison.json'),
    report = await read(file)
  expect(report.executed).toBe(6)
  expect(report.cases[0].recheck.seed).toBe(43)
  report.cases[0].recheck.seed = 42
  await writeFile(file, JSON.stringify(report))
  await expect(cli('import', 'invalid', args.out)).rejects.toThrow('复测')
  expect(await run({ confirmTrials: 1, out: args.out + '-equal', b: args.a })).toBe(0)
  expect((await panel()).detail.reliability.reviewed).toBe(0)
})

test('follow-up execution error stays separate from the primary result', async () => {
  const { run, args, suite, panel } = await setup()
  suite.cases[0].prompt = 'verify-error'
  await writeFile(args.benchmarkPath, JSON.stringify(suite))
  expect(await run({ confirmTrials: 1 })).toBe(2)
  expect((await panel()).detail.reliability).toMatchObject({ errors: 0, verdict: '有异常待排查' })
})
