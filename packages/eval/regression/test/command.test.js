import { test, expect, vi, afterEach } from 'vitest'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { runRegression } from '../command.js'
import { readJson, save } from '../src/common.js'
import { runSuite, showComparison, showRun, isRegressionReport } from '../src/engine.js'
import { demo } from '../src/demo.js'

const example = (name) => fileURLToPath(new URL('../examples/' + name, import.meta.url))
const invoke = async (...args) => {
  let out = '',
    err = ''
  const code = await runRegression(args, {
    stdout: { write: (s) => (out += s) },
    stderr: { write: (s) => (err += s) },
  })
  return { code, out, err }
}
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

test('standalone command handles legacy v1 files, non-overwrite, gates and explicit live opt-in', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-eval-cli-'))
  const [review, suite, merged, base, next, missing, broken, live] = [
    'review',
    'suite',
    'merged',
    'base',
    'next',
    'missing',
    'broken',
    'live',
  ].map((n) => join(root, n + '.json'))
  expect((await invoke()).out).toContain('DSH Eval')
  expect((await invoke('bad')).code).toBe(2)
  expect((await invoke('demo')).out).toContain('表现改善')
  expect((await invoke('scan', example('session.jsonl'), review)).code).toBe(0)
  const [id] = (await readJson(review)).candidates.map((c) => c.id)
  expect((await invoke('approve', review, suite, id)).out).toContain('已选 1')
  expect((await invoke('merge', merged, suite, suite)).out).toContain('共 1')
  expect((await invoke('fixture', suite, example('before.json'), base)).code).toBe(0)
  expect((await invoke('fixture', suite, example('before.json'), base)).err).toContain('未运行')
  expect((await invoke('fixture', suite, example('after.json'), next, '1')).code).toBe(0)
  expect((await invoke('report', next)).out).toContain('失败 1')
  expect((await invoke('compare', base, next)).code).toBe(0)
  expect((await invoke('compare', next, base, '--gate')).code).toBe(0)
  await save(missing, {})
  expect((await invoke('fixture', suite, missing, broken, '1')).code).toBe(2)
  expect((await invoke('compare', base, broken, '--gate')).code).toBe(2)
  const fetch = vi.fn(async (_url, { body, headers }) => {
    const { messages } = JSON.parse(body)
    expect(headers.authorization).toBe('Bearer mock')
    if (messages.length > 2) expect(messages[2].reasoning_content).toBe('test')
    return Response.json({
      choices: [
        messages.length > 2
          ? { finish_reason: 'stop', message: { content: 'ok' } }
          : {
              finish_reason: 'tool_calls',
              message: {
                reasoning_content: 'test',
                tool_calls: [{ id: '1', function: { name: 'read', arguments: '{"path":"file"}' } }],
              },
            },
      ],
    })
  })
  vi.stubGlobal('fetch', fetch)
  vi.stubEnv('REGRESSION_API_URL', 'https://example.invalid/v1/chat/completions')
  vi.stubEnv('REGRESSION_API_KEY', 'mock')
  expect((await invoke('run', suite, 'model', live)).code).toBe(2)
  expect(fetch).not.toHaveBeenCalled()
  expect((await invoke('run', suite, 'model', live, '--live')).code).toBe(0)
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('bounded virtual tools report bad arguments and timeouts without touching a user file', async () => {
  const { suite } = await demo()
  expect(isRegressionReport({ benchmark: 'classic' })).toBe(false)
  suite.cases = suite.cases.slice(0, 1)
  suite.cases[0].files = { a: 'ok' }
  const backend = {
    mode: 'dsh',
    provider: 'test',
    model: 'offline',
    async infer({ step, messages, index }) {
      if (index === 2) return { text: 'done', calls: [], tokens: 2 }
      if (step === 1)
        expect(messages.slice(-4).map((m) => m.content)).toEqual([
          'Invalid JSON',
          'Invalid path',
          'ok',
          'Unsupported tool or arguments',
        ])
      return {
        text: '',
        tokens: 2,
        calls: ['bad', '{}', '{"path":"a"}', '{"path":"b"}'].map((args, i) => ({
          id: String(i),
          name: i === 3 ? 'other' : 'read',
          arguments: args,
        })),
      }
    },
  }
  const partial = await runSuite(suite, backend, 2)
  expect(showRun(partial)).toContain('5 tokens')
  partial.cases[0].topic = ''
  expect(showRun(partial)).toContain('超过步数限制')
  expect(showComparison(partial, partial)).toContain('表现波动')
  const failed = await runSuite(suite, {
    ...backend,
    infer() {
      throw Error()
    },
  })
  expect(showRun(failed)).toContain('调用失败')
  expect(showComparison(failed, failed)).toContain('无有效试验')
  vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(AbortSignal.abort())
  try {
    expect(showRun(await runSuite(suite, backend))).toContain('请求超时')
  } finally {
    vi.restoreAllMocks()
  }
})
