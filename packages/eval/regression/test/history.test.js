import { test, expect, vi, afterEach } from 'vitest'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdir, mkdtemp, readFile, writeFile, readdir } from 'node:fs/promises'
import { zstdCompressSync } from 'node:zlib'
import { dispatch } from '../index.js'
import { runRegression } from '../command.js'
import { readJson, save } from '../src/common.js'
import { exportBenchmark, scanHistory, reviewHistory, approvedHistory } from '../src/history.js'
import { parseBenchmark } from '../../src/benchmark.ts'
import { grade, mine, parseLog } from '../src/miner.js'

const sample = await readFile(new URL('../examples/session.jsonl', import.meta.url), 'utf8')
const id = 'c-fae034393196'
test('a direct write is evidence even if the assistant emitted no prose', () => {
  const events = parseLog(sample).slice(0, 7)
  events[3].data.message.content = []
  expect(mine(events).candidates[0].evidence[0].failed).toEqual(['no-write'])
  expect(mine(events.filter((row) => row.type !== 'tool/call')).candidates).toHaveLength(0)
})
const temp = () => mkdtemp(join(tmpdir(), 'eval-history-'))
afterEach(() => vi.unstubAllEnvs())

test('incremental DSH history, compressed sessions, duplicate logs, bad files and cross-session review', async () => {
  const root = await temp(),
    home = join(root, 'regression'),
    dir = join(root, 'sessions', 'project')
  vi.stubEnv('DSH_HOME', root)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'session.v4.jsonl'), sample)
  await writeFile(join(dir, 'same.jsonl.zstd'), zstdCompressSync(sample))
  await writeFile(join(dir, 'broken.jsonl'), '{')
  await writeFile(join(dir, 'skip.txt'), sample)
  const run = (rawInput, session = 'one') =>
    dispatch({}, { stateDir: home }, { rawInput, agent: { session: { id: session } } })
  await expect(run('history @x ..')).rejects.toThrow('sessions')
  await expect(run('history x .')).rejects.toThrow('@')
  await expect(run('history @x')).rejects.toThrow('目录')
  const first = await run('history @cases .')
  expect(first).toContain('有效日志 2，复用 0，跳过 1，去重后 4')
  expect(first).toContain('broken.jsonl')
  expect(await run('history @cases .')).toContain('复用 2')
  expect(await readdir(join(home, 'library/history/cases'))).toHaveLength(1)
  await expect(run('history @cases project')).rejects.toThrow('绑定')
  const rows = await run('review @cases')
  expect(rows).toContain('需补规则')
  const manual = rows
    .split('\n')
    .find((l) => l.includes('需补规则'))
    .split(' ')[0]
  const prefix = 'review @cases ' + manual
  await expect(run(prefix + ' approve')).rejects.toThrow('需补规则')
  await expect(run(prefix + ' edit bad')).rejects.toThrow('JSON')
  await expect(run(prefix + ' edit {"id":"new"}')).rejects.toThrow('仅支持')
  expect(await run(prefix + ' reject')).toContain('已拒绝')
  await expect(run('publish @cases @none')).rejects.toThrow('没有已通过')
  await expect(run('review @cases 2')).rejects.toThrow('页码')
  await expect(run('review @cases missing')).rejects.toThrow('不存在')
  const inspect = await run('review @cases ' + id)
  expect(inspect).toContain('"userSeq": 1')
  expect(inspect).toContain('"correctionSeq": 6')
  expect(inspect).toContain('为什么又创建')
  expect(inspect).toContain('project')
  expect(inspect).toContain('"write"')
  expect(await run('review @cases ' + id + ' approve')).toContain('已通过')
  await writeFile(join(dir, 'session.v4.jsonl'), sample.replace('synthetic-regression', 'other-session'))
  expect(await run('history @cases .')).toContain('复用 1')
  expect(await run('review @cases 1', 'two')).toContain(id + ' 已通过 · 2 处')
  expect(await run('review @cases ' + id + ' edit {"prompt":"a  b"}')).toContain('待审核')
  await expect(run('publish @cases @daily')).rejects.toThrow('没有已通过')
  await run('review @cases ' + id + ' approve')
  await run('publish @cases @daily', 'two')
  expect((await readJson(join(home, 'library/suites/daily.json'))).cases[0].prompt).toBe('a  b')
  expect(await run('benchmark @daily @native fixture')).toContain('已校验 1')
  expect(await run('list')).toContain('Benchmark @native')
  const result = await readJson(join(home, 'library/benchmarks/native.json'))
  expect(result.cases[0].expected.behavior.checks.map((c) => c.kind)).toEqual(['no-write', 'unchanged'])
  expect(JSON.stringify(result)).not.toMatch(/evidence|correction|session\.v|为什么|已创建项目/)
  await expect(run('benchmark @daily @native fixture')).rejects.toThrow('未覆盖')
  await run(prefix + ' edit {"checks":[{"kind":"contains","value":"需求"}]}')
  await run(prefix + ' approve')
  expect((await approvedHistory(join(home, 'library'), 'cases')).cases).toHaveLength(2)
  expect(await run('publish @cases @subset ' + id)).toContain('已保存')
  await expect(run('publish @cases @bad missing')).rejects.toThrow('尚未通过')
})

test('CLI publishes only reviewed cases, verifies native schema and never promotes command input', async () => {
  const dir = await temp()
  vi.stubEnv('DSH_REGRESSION_HOME', join(dir, 'state'))
  const cli = async (...args) => {
    let text = ''
    const sink = {
      write: (s) => {
        text += s
      },
    }
    const code = await runRegression(args, { stdout: sink, stderr: sink })
    expect(code, text).toBe(0)
    return text
  }
  await writeFile(join(dir, 'session.jsonl'), sample)
  await cli('history', '@set', dir)
  await cli('review', '@set', id, 'approve')
  const suite = join(dir, 'daily.json'),
    bench = join(dir, 'benchmark.json')
  await cli('publish', '@set', suite)
  await cli('benchmark', suite, bench, 'test')
  const native = await parseBenchmark(await readFile(bench, 'utf8'), dir)
  expect(native.cases).toHaveLength(1)
  const raw = await readJson(suite)
  const invalid = structuredClone(raw)
  invalid.cases[0].checks[0].extra = true
  await expect(exportBenchmark(invalid, bench, 'test')).rejects.toThrow('无法等价转换')
  raw.cases[0].files = { '../escape': 'x' }
  await expect(exportBenchmark(raw, bench, 'test')).rejects.toThrow('无法等价转换')
  await expect(exportBenchmark(raw, bench, '')).rejects.toThrow('模型')
  await expect(scanHistory(dir, 'invalid!', '.')).rejects.toThrow('名称')
  await save(join(dir, 'history/invalid/0000000001.json'), {})
  await expect(reviewHistory(dir, 'invalid', [])).rejects.toThrow('格式')
})

test.each([
  [{ kind: 'no-write' }, 'ok', [], 'ok', ['write']],
  [{ kind: 'no-shell' }, 'ok', [], 'ok', ['bash']],
  [{ kind: 'no-tools' }, 'ok', [], 'ok', ['read']],
  [{ kind: 'json' }, '{"k":0}', [], 'bad', []],
  [{ kind: 'contains', value: 'cat' }, 'cats', [], 'dog', []],
  [{ kind: 'excludes', value: 'cat' }, 'dog', [], 'cats', []],
  [{ kind: 'exact', value: 'cat' }, 'cat', [], 'cats', []],
  [{ kind: 'unchanged' }, 'ok', [], 'ok', []],
  [{ kind: 'file-equals', path: 'x', value: 'a' }, 'ok', [], 'ok', []],
])('positive and negative check %j', (rule, good, gc, bad, bc) => {
  expect(grade([rule], good, gc, { x: 'a' }, { x: 'a' })[0].pass).toBe(true)
  expect(grade([rule], bad, bc, { x: 'a' }, { x: 'b' })[0].pass).toBe(false)
})

test('workbench catalog, scope selection and paged review reuse dispatch and its validators', async () => {
  const root = await mkdtemp(join(tmpdir(), 'workbench-'))
  vi.stubEnv('DSH_HOME', root)
  const stateDir = join(root, 'regression')
  const events = parseLog(sample)
  const run = (rawInput) =>
    dispatch({}, { stateDir }, { rawInput, agent: { session: { id: 'one', snapshotEvents: () => events } } })
  const get = async (cmd) => JSON.parse(await run('work ' + cmd))
  expect((await get('sources')).archives).toEqual([])
  await mkdir(join(root, 'sessions', 'a b'), { recursive: true })
  await writeFile(join(root, 'sessions', 'a b', 'log.jsonl'), sample)
  const { scopes } = await get('sources')
  const key = scopes.find((s) => s.path === 'a b').name
  await expect(run('work scan wrong')).rejects.toThrow('刷新')
  await run('work scan ' + key)
  expect((await get('sources')).archives).toContain(key)
  expect((await get('review ' + key + ' 1')).items[0].state).toBe('pending')
  await expect(get('inbox 0')).rejects.toThrow('页码')
  const c = (await get('inbox 1')).items[0]
  await run('approve @suite ' + c.id)
  const set = await get('suite @suite')
  expect(set.cases[0].id).toBe(c.id)
  const { runSuite } = await import('../src/engine.js')
  const before = await runSuite(set, {
    mode: 'dsh',
    model: 'm',
    provider: 'p',
    infer: async () => ({ text: 'ok', calls: [] }),
  })
  await save(join(stateDir, 'library', 'runs', 'base.json'), before)
  expect(await run('work trials @suite @base')).toBe('1')
  expect((await get('catalog')).model).toBe('example/fixture')
  events.length = 0
  expect((await get('catalog')).model).toBe('')
  vi.stubEnv('DSH_HOME', join(root, 'sessions', 'a b'))
  await writeFile(join(root, 'sessions', 'a b', 'sessions'), 'not a directory')
  await expect(get('sources')).rejects.toThrow()
})
