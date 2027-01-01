import { test, expect, vi, afterEach } from 'vitest'
import { mkdtemp, readFile, writeFile, mkdir, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomInt } from 'node:crypto'
import { zstdCompressSync } from 'node:zlib'
import { verifyArtifact, pageFor } from '../src/verify.js'
import { blind } from '../src/blind.js'
import { analyse, capture, intent, nodes } from '../src/lab-stats.js'
import { approvedNodes, scanHistory, reviewHistory } from '../src/history.js'
import { dispatch } from '../index.js'

vi.mock('node:crypto', async (importOriginal) => {
  const crypto = await importOriginal()
  return { ...crypto, randomInt: vi.fn(crypto.randomInt) }
})
afterEach(() => vi.unstubAllEnvs())
const dir = () => mkdtemp(join(tmpdir(), 'lab-check-'))
test('model calibration swaps both sides and filters disagreement and invalid votes', async () => {
  const home = await dir()
  const stream = async function* ({ model, messages }) {
    const obj = JSON.parse(messages[0].content[0].text)
    if (model === 'error') throw Error('no response')
    yield {
      type: 'text-delta',
      index: 0,
      text:
        model === 'biased'
          ? '左'
          : model === 'bad'
            ? 'reject'
            : model === 'tie'
              ? '平局'
              : obj.左 === 'good'
                ? '左'
                : '右',
    }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const doVote = async (judges, human) => {
    const env = { ctx: { llm: { stream } } }
    const ask = await blind(
      home,
      's',
      { op: 'blind' },
      { prompt: 'task', a: 'good', b: 'bad', caseId: 'x', names: ['A', 'B'] },
      env,
    )
    const params = {
      key: ask.key,
      judges,
      human: human || (ask.left === 'good' ? '左' : '右'),
      rubric: 'test',
    }
    const plan = await blind(home, 's', { ...params, op: 'judgePlan' }, null, env)
    expect(plan.count).toBeGreaterThan(0)
    await expect(blind(home, 's', { ...params, op: 'judge', rubric: 'changed' }, null, env)).rejects.toThrow(
      '核对',
    )
    return blind(home, 's', { ...params, op: 'judge' }, null, env)
  }
  const now = vi.spyOn(Date, 'now').mockReturnValue(0)
  await blind(home, 'unused', { op: 'blind' }, {}, {})
  await blind(home, 'second', { op: 'blind' }, {}, {})
  now.mockRestore()
  // Exercise both display orders explicitly, including the revealed identities.
  randomInt.mockReturnValueOnce(0).mockReturnValueOnce(1)
  const direct = await doVote('test/a', '平局')
  expect(direct.left).toBe('A')
  expect(direct.verdict).toContain('分歧')
  const swapped = await doVote('test/a test/b')
  expect(swapped).toMatchObject({ left: 'B', human: 'A', verdict: '与人工一致' })
  expect((await doVote('test/tie', '平局')).human).toBe('平局')
  const r = await doVote('test/bad test/biased test/error')
  expect(r.results.map((x) => x.vote)).toEqual(['无效', '顺序敏感', '无效'])
  expect(r.verdict).toContain('复核')
})
test('artifact verification isolates inputs and prevents tags from terminating the wrapper', async () => {
  const root = await dir()
  const input = { source: '<button id="go">x</button>', selector: 'button', type: 'web', expected: 'x' }
  const result = await verifyArtifact(root, input, {}, null, async (file) => {
    expect(await readFile(file, 'utf8')).toContain('sandbox="allow-scripts"')
    return { checks: [true, false] }
  })
  expect(result.passed).toBe(1)
  expect(pageFor({ type: 'code', source: 'x=>x', expected: '[{"args":[1],"result":1}]' })).toContain(
    'DSH_RESULT',
  )
  expect(() => pageFor({ ...input, selector: '' })).toThrow('选择器')
  await expect(verifyArtifact(root, { type: 'file', source: '', expected: 'x' }, {})).rejects.toThrow('为空')
})
test('skill events, calls, costs, token deltas and interaction use recorded trials', () => {
  const out = capture({
    events: [
      { type: 'request/context', data: { provider: 'test', model: 'fast' } },
      { type: 'tool/call', data: { name: 'skill', arguments: '{"name":"write"}' } },
      { type: 'tool/call', data: { name: 'skill', arguments: '{"skill":"edit"}' } },
      { type: 'tool/call', data: { name: 'skill', arguments: '{}' } },
      { type: 'tool/call', data: { name: 'skill', arguments: 'x' } },
      { type: 'tool/result', data: { message: { isError: true } } },
      { type: 'tool/result', data: {} },
      { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'ok' }] } } },
    ],
  })
  expect(out).toMatchObject({ failures: 1, recovered: true, route: 'test/fast', answer: 'ok' })
  const row = (pass, ms) => ({
    id: 'x',
    pass,
    ms,
    tokens: 100,
    context: 75,
    cost: 0.1,
    tools: ['skill'],
    ...out,
  })
  const groups = [
    [true, true],
    [true, false],
    [false, true],
    [true, true],
  ].map(([a, b], i) => ({
    id: String(i),
    name: 'p' + i,
    joint: i === 3,
    rows: [row(a, i === 1 ? 2 : 3), row(b, 2)],
  }))
  const result = analyse(groups, 2, 'fast')
  expect(result.interaction).toBe(100)
  expect(result.rows[1].cost).toBe(0.2)
  expect(result.winner).toBe('1')
  expect(result.advice.join('')).toContain('冲突')
  groups[1].rows[0].route = ''
  groups[1].rows[1].route = ''
  groups[1].rows[0].ms = null
  expect(analyse(groups, 2, 'fast').effects[0].ms).toBeNull()
  groups[1].rows[0].pass = null
  expect(analyse(groups, 4, 'cheap').interaction).toBeNull()
  expect(analyse([groups[1]], 1, 'fast').winner).toBeUndefined()
  expect(intent('网页测试费用').priority).toBe('cheap')
  expect(intent('更快').priority).toBe('fast')
  expect(intent('abc').scene).toBe('optimize')
})
test('replay derives only approved past nodes, guards changed logs and restores audited context', async () => {
  const root = await dir(),
    library = join(root, 'library'),
    base = join(root, 'sessions', 'work')
  await mkdir(base, { recursive: true })
  const alias = join(await dir(), 'session-home')
  await symlink(root, alias, 'junction')
  vi.stubEnv('DSH_HOME', alias)
  const text = await readFile(new URL('../examples/session.jsonl', import.meta.url), 'utf8')
  const file = join(base, 'a.jsonl.zstd')
  await writeFile(file, zstdCompressSync(text))
  await scanHistory(library, 'history', base)
  await reviewHistory(library, 'history', ['c-fcd13762f5d9', 'approve'])
  const list = await approvedNodes(library, 'history', 'c-fcd13762f5d9')
  expect(list.length).toBe(1)
  expect(list[0].context).toBeTruthy()
  const call = async (input) =>
    JSON.parse(
      await dispatch(
        {},
        { stateDir: root },
        {
          agent: { session: { id: 'a', snapshotEvents: () => [] } },
          rawInput: 'studio ' + encodeURIComponent(JSON.stringify({ kind: 'lab', ...input })),
        },
      ),
    )
  expect(await call({ op: 'nodes', archive: 'history' })).toHaveLength(1)
  expect(
    (await call({ op: 'plan', source: 'history', archive: 'history', trials: 1, budget: 10, goal: '配置' }))
      .runs,
  ).toBe(6)
  expect((await call({ op: 'suggest', goal: '写作技能' })).scene).toBe('skill')
  expect((await call({ op: 'suggest', goal: '配置' })).ids).toHaveLength(3)
  expect(
    (
      await call({
        op: 'plan',
        goal: '历史',
        source: 'node',
        archive: 'history',
        node: list[0].key,
        contains: 'x',
        trials: 1,
        budget: 2,
      })
    ).origin.context,
  ).toBe(false)
  for (const [name, parent] of [
    ['plain', join(root, 'sessions')],
    ['unrelated', await dir()],
  ]) {
    const folder = join(parent, 'new')
    await mkdir(folder)
    await writeFile(join(folder, 'a.jsonl'), text)
    await scanHistory(library, name, folder)
    await reviewHistory(library, name, [list[0].key, 'approve'])
    const item = (await approvedNodes(library, name, list[0].key))[0]
    expect(item.context).toBe(name === 'plain' ? list[0].context : '')
  }
  await writeFile(file, zstdCompressSync(text + '\n'))
  await expect(approvedNodes(library, 'history', list[0].key)).rejects.toThrow('变化')
})

test('browser waits for visible evidence, isolates failures and closes on abort', async () => {
  const root = await dir()
  const file = join(root, 'test.html')
  await writeFile(file, 'test')
  const close = vi.fn()
  const locator = {
    first() {
      return this
    },
    filter() {
      return this
    },
    waitFor: vi.fn(),
    click: vi.fn(),
    innerText: async () => '42',
    textContent: async () => 'DSH_RESULT_10',
  }
  const page = {
    locator: () => locator,
    frameLocator() {
      return this
    },
    screenshot: async ({ path }) => writeFile(path, 'mock'),
    setDefaultTimeout: vi.fn(),
    goto: vi.fn(),
  }
  const launchPersistentContext = vi.fn(async () => ({ close, pages: () => [page] }))
  vi.resetModules()
  vi.doMock('playwright-core', () => ({ chromium: { launchPersistentContext } }))
  try {
    const { renderBrowser } = await import('../src/verify.js')
    const controller = new AbortController()
    const render = () =>
      renderBrowser(file, root, 'edge', controller.signal, { type: 'web', selector: '#go', expected: '42' })
    expect((await renderBrowser(file, root, undefined, undefined, { type: 'code' })).checks).toEqual([
      true,
      false,
    ])
    expect((await render()).checks).toEqual([true])
    locator.click.mockRejectedValueOnce(Object.assign(Error(), { name: 'TimeoutError' }))
    expect((await render()).checks).toEqual([false])
    locator.click.mockRejectedValueOnce(Error('bad selector'))
    await expect(render()).rejects.toThrow('bad selector')
    locator.click.mockImplementationOnce(() => {
      controller.abort()
      controller.signal.throwIfAborted()
    })
    await expect(render()).rejects.toThrow()
    expect(close).toHaveBeenCalledTimes(6)
    expect(launchPersistentContext.mock.calls[1][1]).toMatchObject({
      executablePath: 'edge',
      chromiumSandbox: true,
      offline: true,
    })
  } finally {
    vi.doUnmock('playwright-core')
    vi.resetModules()
  }
})
