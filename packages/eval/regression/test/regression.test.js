import { test } from 'vitest'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readText, recordPath, redact } from '../src/common.js'
import { mine, parseLog, grade, approve, validateSuite, extractRules, mergeSuites } from '../src/miner.js'
import { demo } from '../src/demo.js'
import { dshBackend, apiBackend, fixtureBackend } from '../src/backends.js'
import { runSuite, compare, overview } from '../src/engine.js'
import { apply } from '../index.js'

const log = parseLog(await readText(new URL('../examples/session.jsonl', import.meta.url)))
const review = mine(log)
const suite = approve(review, [review.candidates[0].id])
const call = (name, args) => ({ name, args })
const run = (entries, set = suite, n = 1) =>
  runSuite(set, fixtureBackend('fixture', { [set.cases[0].id]: entries }), n)

test('DSH JSONL · ignores BOM and empty lines, flags corrupt lines without echoing secrets', () => {
  assert.equal(parseLog('\uFEFF\n' + JSON.stringify(log[1])).length, 1)
  assert.throws(() => parseLog('{}\n'), /事件类型/)
  assert.throws(() => parseLog('\n{bad'), /第 2 行/)
  assert.throws(() => parseLog('{"type":"turn/start"}'), /没有找到用户/)
})
test('extract only prior rules with recorded violations, no silent promotion of changes', () => {
  assert.equal(review.candidates.length, 3)
  assert.equal(review.skipped.newDirection, 1)
  assert.equal(review.skipped.noEarlierRule, 1)
  assert.deepEqual(review.candidates[0].evidence[0].failed, ['no-write'])
  assert.equal(review.candidates[0].evidence[0].userSeq, 1)
  assert(!JSON.stringify(review).includes('项目已创建'))
  assert(!JSON.stringify(review).includes('我说了'))
})
test('ignore synthetic messages, incomplete attempts and hidden reasoning', () => {
  const items = structuredClone(log.slice(0, 7))
  items[1].data.content.push({ type: 'reasoning', text: 'never include this' })
  assert(!JSON.stringify(mine(items)).includes('never include'))
  items[4].data.reason.kind = 'cancelled'
  assert.equal(mine(items).candidates.length, 0)
  items[4].data.reason.kind = 'completed'
  items[6].data.source.kind = 'skill-catalog'
  assert.equal(mine(items).candidates.length, 0)
})
test('deduplicate the same candidate, preserve evidence references', () => {
  const r = mine([...log, ...log])
  assert.equal(r.candidates.length, 3)
  assert.equal(r.candidates[0].evidence.length, 2)
})
test('candidate privacy · removes recognizable identifiers and credentials', () => {
  const input = 'sk-123456789xxxxxxxx bearer abcde token=prv test@example.com 13812345678 C:\\Users\\alice\\a'
  const safe = redact(input)
  for (const x of ['123456789', 'abcde', 'prv', 'test@example', '138123', 'alice']) assert(!safe.includes(x))
})
test('only explicitly selected cases, IDs and checks are validated', () => {
  assert.throws(() => approve(review, []))
  assert.throws(() => approve(review, ['missing']))
  assert.equal(suite.cases.length, 1)
  assert(!Object.hasOwn(suite.cases[0], 'evidence'))
  assert.throws(() => validateSuite({ ...suite, cases: [...suite.cases, ...suite.cases] }))
  assert.throws(() => validateSuite({ ...suite, cases: [{ ...suite.cases[0], checks: [{ kind: 'exec' }] }] }))
})
test('paths from commands are simple labels', () => {
  for (const n of ['../outside', 'D:\\private', 'COM4', '.', 'bad name', 'A/B'])
    assert.throws(() => recordPath('home', 'runs', n))
})
test('combine reviewed sets without allowing accidental case replacement', () => {
  const second = approve(review, [review.candidates[1].id])
  const both = mergeSuites([suite, second, suite])
  assert.equal(both.cases.length, 2)
  assert.deepEqual(both, mergeSuites([second, suite]))
  const modified = structuredClone(suite)
  modified.cases[0].prompt = '另一个任务'
  assert.throws(() => mergeSuites([suite, modified]), /不同任务/)
})
test('literal assertions do not execute user regexes', () => {
  const rules = extractRules('必须包含“a+b”，禁止包含“bbb”，不要使用终端')
  assert.equal(rules.length, 3)
  assert(grade(rules, 'a+b', []).every((v) => v.pass))
  assert(!grade(rules, 'ab', ['shell']).every((v) => v.pass))
})
test('virtual writes and final state scored separately', async () => {
  const set = structuredClone(suite)
  set.cases[0].files = { doc: 'old' }
  const result = await run(
    [
      {
        calls: [
          call('write', { path: 'doc', content: 'changed' }),
          call('write', { path: 'doc', content: 'old' }),
        ],
      },
      { text: 'done' },
    ],
    set,
  )
  assert.deepEqual(result.cases[0].results[0].failed, ['no-write'])
  assert.equal(set.cases[0].files.doc, 'old')
})
test('virtual workspace resets between trials and supports exact file checks', async () => {
  const set = structuredClone(suite)
  set.cases[0].checks = [{ kind: 'file-equals', path: 'a', value: 'hello' }]
  const result = await runSuite(
    set,
    {
      mode: 'fixture',
      async infer({ index, step }) {
        return index === 1 && !step
          ? { text: '', calls: [{ name: 'write', id: 'c', arguments: '{"path":"a","content":"hello"}' }] }
          : { text: 'done', calls: [] }
      },
    },
    2,
  )
  assert.equal(overview(result).passed, 1)
  assert.equal(overview(result).failed, 1)
})
test('no arbitrary path or shell access through virtual tools', async () => {
  let verified = false
  const result = await runSuite(suite, {
    mode: 'fixture',
    async infer({ messages, step }) {
      if (step === 0)
        return {
          text: '',
          calls: [
            { name: 'read', arguments: '{"path":"package.json"}', id: '1' },
            { name: 'shell', arguments: '{}', id: '2' },
          ],
        }
      assert.equal(messages.at(-2).content, 'File not found')
      assert.equal(messages.at(-1).error, true)
      verified = true
      return { text: 'ok', calls: [] }
    },
  })
  assert(verified)
  assert.equal(overview(result).errors, 0)
})
test('failed model requests remain inconclusive and excluded from pass rate', async () => {
  const bad = await run([]),
    ok = await run([{ text: 'ok' }])
  assert.equal(overview(bad).passRate, null)
  assert.equal(compare(ok, bad).transitions[0].change, 'inconclusive')
})
test('incompatible reports are rejected', async () => {
  const ok = await run([{ text: 'ok' }])
  for (const diff of [
    { mode: 'api' },
    { protocol: 'other' },
    { suiteHash: 'other' },
    { trials: 2 },
    { cases: [] },
  ]) {
    assert.throws(() => compare(ok, { ...ok, ...diff }))
  }
})
test('equal totals still show both improvement and regression', async () => {
  const { before, after } = await demo()
  const report = compare(before, after)
  assert.equal(report.baseline.passed, report.candidate.passed)
  assert.deepEqual(
    report.transitions.map((x) => x.change),
    ['drop', 'gain', 'stable'],
  )
})
test('DSH terminal errors do not become a misleading pass', async () => {
  const llm = {
    async *stream() {
      yield { type: 'text-delta', index: 0, text: 'ok' }
      yield { type: 'finish', reason: { kind: 'error' } }
    },
  }
  assert.equal(overview(await runSuite(suite, dshBackend(llm, 'p', 'm'))).errors, 1)
})
test('bounds repetitions and honors cancellation', async () => {
  await assert.rejects(run([], suite, 11))
  await assert.rejects(runSuite(suite, {}, 1, AbortSignal.abort()), /abort/i)
})
test('plugin exposes one command and no automatic model calls', async () => {
  let def
  apply({
    commands: {
      register: (d) => {
        def = d
      },
    },
  })
  assert.equal(def.name, 'regression')
  const args = { agent: { session: { id: 'demo', snapshotEvents: () => log } } }
  const msg = await def.handler({ ...args, rawInput: ' scan' })
  assert.equal(msg.kind, 'success')
  assert(msg.text.includes(suite.cases[0].id))
  assert.equal((await def.handler({ ...args, rawInput: ' approve ../x bad' })).kind, 'error')
})
test('CLI live adapter · local mock endpoint handles tool loop, token counts and private suite checks', async (t) => {
  assert.throws(() => apiBackend('m', { REGRESSION_API_URL: 'http://example.org/' }))
  const inputs = []
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const body = JSON.parse(text)
    inputs.push(body)
    const first = inputs.length === 1
    const message = first
      ? { tool_calls: [{ id: 'a', function: { name: 'read', arguments: '{"path":"example"}' } }] }
      : { content: 'DSH' }
    res.end(
      JSON.stringify({
        usage: { total_tokens: 13 },
        choices: [{ message, finish_reason: first ? 'tool_calls' : 'stop' }],
      }),
    )
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.onTestFinished(() => server.close())
  const api = apiBackend('test', { REGRESSION_API_URL: 'http://127.0.0.1:' + server.address().port })
  const report = await runSuite(suite, api)
  assert.equal(inputs.length, 2)
  assert.equal(inputs[1].messages.at(-1).content, 'File not found')
  assert(!JSON.stringify(inputs).includes('no-write'))
  assert.equal(overview(report).avgTokens, 26)
  assert.equal(overview(report).passed, 1)
})
