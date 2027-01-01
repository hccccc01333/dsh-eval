import { test, expect, vi, afterEach } from 'vitest'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { apply, dispatch } from '../index.js'
import { mountChat } from '../host.js'
import { readText, defaultHome, labels, readJson, save, digest } from '../src/common.js'
import { demo } from '../src/demo.js'
import { parseLog, mine, turns, grade, extractRules, validateSuite } from '../src/miner.js'
import { dshBackend } from '../src/backends.js'

const log = parseLog(await readText(new URL('../examples/session.jsonl', import.meta.url)))
const ids = mine(log).candidates.map((candidate) => candidate.id)
const model = {
  type: 'assistant/message',
  data: { message: { role: 'assistant', source: { kind: 'model', provider: 'local', model: 'tiny' } } },
}
const agent = (id, events = log) => ({ session: { id, snapshotEvents: () => events } })
const state = () => mkdtemp(join(tmpdir(), 'dsh-eval-chat-'))
afterEach(() => vi.unstubAllEnvs())

test('detects installed web layers and handles mixed profiles during an upgrade', () => {
  const plugin = vi.fn()
  const profile = { startedBundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] }
  const ctx = { get: () => profile, plugin }
  expect(mountChat({ get: () => undefined })).toBe(false)
  expect(mountChat(ctx)).toBe(true)
  profile.startedBundles.push('dsh-regression')
  expect(mountChat(ctx)).toBe(true)
  expect(plugin).toHaveBeenCalledTimes(1)
  expect(mountChat(ctx, { mode: 'cli' })).toBe(false)
  expect(() => mountChat(ctx, { mode: 'unknown' })).toThrow('mode')
})

test('session records stay private until explicitly copied, then retain the baseline fingerprint', async () => {
  const home = await state()
  vi.stubEnv('DSH_HOME', home)
  vi.stubEnv('DSH_REGRESSION_HOME', '')
  expect(defaultHome()).toBe(join(home, 'regression'))
  vi.stubEnv('DSH_HOME', '')
  expect(defaultHome()).toBe(join(homedir(), '.dsh', 'regression'))
  vi.stubEnv('DSH_REGRESSION_HOME', home)
  let command,
    requests = 0
  const llm = {
    async *stream({ messages }) {
      requests++
      if (messages.length === 1 && messages[0].content[0].text.includes('只讨论')) {
        yield { type: 'tool-call-delta', index: 0, id: 'a', name: 'read', argumentsDelta: '{"path":"a"}' }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
        return
      }
      yield { type: 'text-delta', index: 0, text: '收到' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  apply({
    commands: {
      register: (def) => {
        command = def
      },
    },
    llm,
  })
  const first = agent('first', [...log, model]),
    second = agent('second', [])
  const call = (who, rawInput, signal) => command.handler({ agent: who, rawInput, signal })
  const text = async (who, rawInput) => {
    const result = await call(who, rawInput)
    expect(result.kind, result.text).toBe('success')
    return result.text
  }
  expect(await dispatch({}, {}, {})).toContain('/regression')
  expect(await text(first, 'help')).toContain('/regression')
  expect(await text(first, 'demo')).toContain('离线演示')
  expect(await text(second, 'scan')).toContain('0 个')
  expect(await text(first, 'list')).toContain('暂无')
  expect((await call(first, 'oops')).kind).toBe('error')
  expect((await call(first, 'show')).kind).toBe('error')
  expect(await text(first, 'approve mine ' + ids.join(' '))).toContain('3 例')
  expect(await text(first, 'show mine')).toContain('local/tiny')
  expect((await call(second, 'show mine')).text).toContain('找不到')
  expect(await text(first, 'merge @shared mine')).toContain('3 例')
  expect(await text(second, 'show @shared')).toContain('未确定')
  expect(await text(second, 'merge @union @shared @shared')).toContain('3 例')
  expect((await call(first, 'merge @shared mine')).text).toContain('未覆盖')
  expect((await call(first, 'merge @../x mine')).kind).toBe('error')
  expect((await call(second, 'run @shared test 1 wrong')).kind).toBe('error')
  expect((await call(second, 'run @shared cancel 1 p/m', AbortSignal.abort())).text).toContain('已取消')
  expect(requests).toBe(0)
  const pending = text(first, 'run mine @base')
  expect((await call(first, 'run mine concurrent')).text).toContain('本会话已有')
  expect((await call(second, 'run @shared @base 1 p/m')).text).toContain('同名评测')
  expect(await pending).toContain('已保存')
  expect((await call(first, 'run mine @BASE')).text).toContain('已存在')
  await text(second, 'run @shared next 1 local/tiny')
  expect(await text(second, 'list')).toContain('@base')
  expect(await text(second, 'report @base')).toContain('未提供')
  expect(await text(second, 'compare @base next')).toContain('两版均失败')
  expect(requests).toBe(8)
})

test('paginates suggestions, skips replacements and ignores feedback without a violation', async () => {
  const user = (content) => ({ type: 'user/message', data: { source: { kind: 'user' }, content } })
  const reply = (content) => ({
    type: 'assistant/message',
    data: { message: { role: 'assistant', content } },
  })
  const many = Array.from({ length: 12 }, (_, i) => [
    user('只回复“' + i + '”'),
    reply('bad'),
    user('我说了'),
  ]).flat()
  expect(await dispatch({}, {}, { agent: agent('long', many), rawInput: 'scan 2' })).toContain('2/2')
  expect(mine([user('只返回JSON'), reply('{}'), user('我说了')]).skipped.noViolation).toBe(1)
  const items = turns([
    user(null),
    user([{ type: 'text' }]),
    user('abc'),
    { type: 'assistant/message' },
    reply(null),
    { type: 'tool/call', data: { name: 'write' } },
    { ...user('new'), surfaceOp: 'replace' },
    reply('ignored'),
  ])
  expect(items).toHaveLength(1)
  expect(items[0].calls).toEqual(['write'])
  expect(items[0].answer).toBe('')
  expect(turns([user('only read'), reply([{ type: 'tool-call', name: 'edit' }])])[0].calls).toEqual(['edit'])
  const checks = [{ kind: 'unchanged' }, { kind: 'file-equals', path: 'empty', value: '' }]
  expect(grade(checks, '', []).map((v) => v.pass)).toEqual([null, null])
  const suite = validateSuite({
    format: 'dsh-regression/suite-1',
    cases: [{ id: 'empty', prompt: 'write empty', checks }],
  })
  expect(suite.cases[0].files).toEqual({})
  expect(grade(extractRules('不得包含“a”'), 'b', [])[0].pass).toBe(true)
  expect(() => grade([{ kind: 'exec' }], '', [])).toThrow()
})

test('a named demo uses the Eval renderer, stays local and never overwrites an export', async () => {
  const stateDir = await state()
  const run = (rawInput, who = 'first') => dispatch({}, { stateDir }, { agent: agent(who, []), rawInput })
  const output = await run('demo preview')
  const path = output.split('\n').at(-1)
  expect(path).toBe(join(stateDir, 'sessions', digest('first').slice(0, 24), 'dashboards', 'preview.html'))
  expect(await readText(path)).toContain('逐项行为变化')
  expect(await run('list')).toContain('看板 preview')
  expect(await run('list', 'other')).not.toContain('preview')
  await expect(run('demo preview')).rejects.toThrow('未覆盖')
  await expect(run('demo @../escape')).rejects.toThrow('名称')
  await expect(run('demo one two')).rejects.toThrow('用法')
  await expect(run('dashboard one two')).rejects.toThrow('用法')
})

test('retest verifies the reviewed suite before billing, inherits trial count and exports a safe comparison', async () => {
  const home = await state()
  const library = join(home, 'library')
  const { suite, before } = await demo()
  const calls = []
  let command
  apply(
    {
      commands: {
        register: (def) => {
          command = def
        },
      },
      llm: {
        async *stream({ provider, model }) {
          calls.push([provider, model])
          yield { type: 'text-delta', index: 0, text: '收到' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      },
    },
    { stateDir: home },
  )
  const invoke = (rawInput, id = 'research') => command.handler({ agent: agent(id, [model]), rawInput })
  const write = (name, value) => save(join(library, 'runs', name + '.json'), value)
  const read = (name) => readJson(join(library, 'runs', name + '.json'))
  await save(join(library, 'suites', 'daily.json'), suite)
  await save(join(library, 'suites', 'short.json'), { ...suite, cases: suite.cases.slice(1) })
  await write('fixture', before)
  expect((await invoke('run @daily')).text).toContain('用法')
  expect((await invoke('retest @daily @fixture')).text).toContain('用法')
  expect((await invoke('retest @daily @fixture @new')).text).toContain('聊天实测')
  expect(calls).toHaveLength(0)
  expect((await invoke('run @daily @base 2 offline/a')).kind).toBe('success')
  const base = await read('base')
  const wrong = structuredClone(base)
  wrong.cases[0].id = 'different'
  await write('wrong', wrong)
  expect((await invoke('retest @daily @wrong @new')).text).toContain('不匹配')
  expect((await invoke('retest @short @base @new')).text).toContain('不匹配')
  expect((await invoke('retest @daily @base @base')).text).toContain('已存在')
  expect(calls).toHaveLength(6)
  const pending = invoke('retest @daily @base @new offline/b', 'another')
  expect((await invoke('run @daily @new')).text).toContain('同名评测')
  const reply = await pending
  expect(reply.kind).toBe('success')
  expect(reply.text).toContain('每例各跑 2 次')
  expect(reply.text).toContain('/regression dashboard @base @new')
  expect((await read('new')).trials).toBe(2)
  expect(calls.slice(6)).toEqual(Array(6).fill(['offline', 'b']))
  expect(await read('base')).toEqual(base)
  base.cases[0].topic = '<script>bad()</script>'
  await write('escaped', base)
  const saved = await invoke('dashboard @escaped @new @review')
  expect(saved.kind).toBe('success')
  const html = await readText(join(library, 'dashboards', 'review.html'))
  expect(html).toContain('&lt;script&gt;')
  expect(html).not.toContain('<script>')
  expect((await invoke('list', 'another')).text).toContain('@review')
  expect((await invoke('dashboard @fixture @new @invalid')).kind).toBe('error')
  await write('junk', {})
  expect((await invoke('dashboard @junk @new @invalid')).kind).toBe('error')
  expect((await invoke('dashboard @new @junk @invalid')).kind).toBe('error')
  expect(await labels(library, 'dashboards')).toEqual(['review'])
  expect(calls).toHaveLength(12)
})

test('invalid files, blocked directories and missing names fail closed', async () => {
  const dir = await state(),
    file = join(dir, 'file')
  await writeFile(file, '{')
  await expect(readJson(file)).rejects.toThrow('JSON')
  await expect(labels(dir, 'file')).rejects.toThrow()
  await expect(save(join(dir, 'file', 'more'), {})).rejects.toThrow()
  await expect(save(join(dir, 'x'.repeat(400)), {})).rejects.toThrow()
})

test('model stream retains tool evidence and distinguishes cancellation from normal completion', async () => {
  const llm = {
    async *stream({ messages }) {
      expect(messages[0].source.replayState).toEqual({ provider: 'x' })
      expect(messages[0].content[0].type).toBe('reasoning')
      yield { type: 'text-delta', text: 'ok', index: 0 }
      yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 2 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const result = await dshBackend(llm, 'x', 'y').infer({
    messages: [
      { role: 'assistant', reasoning: 'r', calls: [{ id: 'x' }], replayState: { provider: 'x' } },
      { role: 'assistant', content: 's', calls: [] },
    ],
  })
  expect(result.tokens).toBe(3)
  const interrupted = {
    async *stream() {
      yield { type: 'text-delta', text: 'ok', index: 0 }
    },
  }
  await expect(dshBackend(interrupted, 'p', 'm').infer({ messages: [] })).rejects.toThrow('流提前结束')
})
