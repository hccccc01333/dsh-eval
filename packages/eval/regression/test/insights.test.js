import { test, expect, vi, afterEach } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { observe, periods } from '../src/observe.js'
import { collect, insights, watch } from '../src/insights.js'
import { auditSuite, reliability, wilson } from '../src/confidence.js'
import { dispatch } from '../index.js'
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})
test('paired intervals, flaky evidence, errors and adaptive checks', () => {
  expect(wilson(0, 0)).toBeNull()
  expect(wilson(5, 10)).toEqual([23.7, 76.3])
  const arm = (...xs) => xs.map((pass) => ({ pass }))
  const a = arm(true, true, true),
    b = arm(false, false, false),
    x = arm(null)
  const stable = { id: 's', a, b: a },
    drop = { id: 'd', a, b },
    mixed = { id: 'm', a: b, b: arm(false, true, false) },
    err = { a: x, b: x }
  expect(reliability([stable]).verdict).toContain('稳定')
  expect(reliability([drop]).verdict).toBe('疑似退化')
  expect(reliability([mixed]).verdict).toBe('存在波动')
  expect(reliability([err]).errors).toBe(1)
  expect(reliability([{ ...drop, recheck: err }]).verdict).toContain('异常')
  expect(reliability([{ ...drop, recheck: stable }]).items[0].state).toBe('未复现')
  expect(reliability([{ ...drop, recheck: drop }]).repeated).toBe(1)
  expect(reliability([{ a: arm(true), b: arm(true) }]).uncertain).toBe(1)
})
test('suite audit catches duplicate prompts, leaked targets, contradictory and repeated checks', () => {
  const rule = (kind, value) => ({ kind, value })
  const item = {
    id: 'one',
    files: {},
    prompt: 'hello [KEY]',
    checks: [rule('exact', 'hello'), rule('exact', 'hello'), rule('contains', 'ok')],
  }
  expect(
    auditSuite([
      item,
      { ...item, id: 'two' },
      { ...item, id: 'three', checks: [rule('exact', 'a'), rule('exact', 'b')] },
      { ...item, id: 'four', checks: [rule('contains', 'aa'), rule('excludes', 'a')] },
      { ...item, id: 'five', checks: [rule('json')] },
    ]),
  ).toMatchObject({ distinct: 1, kinds: 4 })
})
const user = (content) => ({
  type: 'user/message',
  time: Date.now(),
  data: { source: { kind: 'user' }, content },
})
const assistant = (content) => ({
  type: 'assistant/message',
  data: { message: { role: 'assistant', content } },
})
const call = { type: 'tool/call', data: { name: 'read', arguments: 'private-argument' } }
const fail = { type: 'tool/result', data: { isError: true } }
const done = { type: 'turn/end', data: { reason: { kind: 'completed' } } }
test('skips detached events and records a final error without feedback', () => {
  const r = observe([done, user(''), user('read'), call, { type: 'tool/result', data: {} }, fail])
  expect(r.candidates).toHaveLength(1)
  expect(auditSuite([{ id: 'mini', prompt: 'simple', files: {}, checks: [] }]).issues).toHaveLength(0)
})
test('signal counters never store tool arguments or model output', () => {
  const prompt = '只讨论，不要修改文件 abc@example.com'
  const r = observe([
    user(prompt),
    call,
    call,
    call,
    fail,
    { type: 'tool/result', data: {} },
    assistant('已完成 private-answer'),
    done,
    user(prompt),
    call,
    assistant('已完成'),
    user('还是报错，我自己来'),
    assistant('x'),
    user('撤销'),
    { type: 'turn/end', data: { reason: { kind: 'cancelled' } } },
    { ...user('end'), time: 0 },
  ])
  expect(JSON.stringify(r)).not.toMatch(/private-|@example/)
  expect(r.candidates[0].evidence).toHaveLength(2)
  expect(r.days.unknown.turns).toBe(1)
  expect(periods(r.days, Date.now())[7]).toMatchObject({
    repeat: 1,
    loop: 1,
    tool: 1,
    recovered: 1,
    completed: 1,
    interrupt: 1,
    dispute: 1,
    takeover: 1,
    undo: 1,
  })
  expect(observe([user('x'.repeat(6100)), call, fail, user('x'), fail]).candidates).toEqual([])
  expect(
    observe([user('只讨论'), { type: 'tool/call', data: { name: 'write' } }, user('我说了只讨论')])
      .candidates,
  ).toHaveLength(1)
})
test('opt in, pause and resume, history decisions, deduplication, weekly report', async () => {
  const root = await mkdtemp(join(tmpdir(), 'watch-'))
  vi.stubEnv('DSH_HOME', root)
  await collect(root)
  await expect(collect(root, 'enable', 'missing')).rejects.toThrow()
  expect((await insights(root, {})).enabled).toBe(false)
  const dst = join(root, 'sessions', 'project')
  await mkdir(dst, { recursive: true })
  const req = (rawInput) => dispatch({}, { stateDir: root }, { rawInput, agent: { session: { id: 'test' } } })
  const get = async (line) => JSON.parse(await req(line))
  const events = [user('只输出JSON'), call, fail, assistant('no'), user('不对')]
  const log = events.map((x) => JSON.stringify(x)).join('\n')
  for (const file of ['one', 'two']) await writeFile(join(dst, file + '.jsonl'), log)
  await writeFile(join(dst, 'bad.jsonl'), 'bad format')
  expect((await get('work sample')).skills.length).toBe(3)
  const scope = (await get('work sources')).scopes[1].name
  await expect(req('work observe enable unknown')).rejects.toThrow('选择')
  await expect(req('work observe refresh')).rejects.toThrow('开启')
  await req('work observe enable ' + scope)
  await collect(root)
  const info = (await get('panel show')).insights
  expect(info).toMatchObject({
    enabled: true,
    logs: 1,
    skipped: 1,
    counts: { pending: 1 },
    spans: { 7: { turns: 2 } },
  })
  const item = (await get('work review ' + info.archive + ' 1')).items[0]
  await req('review @' + info.archive + ' ' + item.id + ' approve')
  await req('work observe refresh')
  expect((await get('panel show')).insights).toMatchObject({ reused: 2, counts: { approved: 1 } })
  await req('work observe pause')
  expect((await get('panel show')).insights.enabled).toBe(false)
  expect(await readFile(await req('work weekly'), 'utf8')).toContain('评测周报')
  const at = Date.now(),
    today = new Date(at).toISOString().slice(0, 10),
    last = new Date(at - 7 * 86400000).toISOString().slice(0, 10)
  const records = [
    { at, group: 'a', a: 50, b: 30 },
    { at, group: 'a', a: 50, b: 60 },
    { at, errors: 1 },
  ]
  const path = join(root, 'library', 'history', info.archive, '0000000001.json')
  const source = JSON.parse(await readFile(path, 'utf8'))
  for (const s of source.sources)
    s.days = { [today]: { turns: 10, signals: 8 }, [last]: { turns: 11, signals: 1 } }
  await writeFile(path, JSON.stringify(source))
  expect((await insights(root, { records, name: 'demo' }, at)).summary.join('')).toMatch(/30 个百分点.*上升/)
  source.sources[1].days = undefined
  await writeFile(path, JSON.stringify(source))
  expect((await insights(root, {})).spans[7].turns).toBe(0)
  const config = join(root, 'observation.json')
  await writeFile(config, JSON.stringify({ ...info, enabled: true, at: 0, path: 'missing' }))
  await collect(root)
  expect((await insights(root, {})).problem).toContain('无法读取')
  await writeFile(config, 'invalid')
  expect((await get('panel show')).insights.problem).toContain('无法读取')
  const report = vi.fn(),
    stop = watch(root, report)
  await vi.waitFor(() => expect(report).toHaveBeenCalled())
  stop()
})
