import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { evalCommand } from '../lib/command.js'
import { executeEval, internals } from '../lib/index.js'
const [bin, benchmark, out] = process.argv.slice(2)
assert(bin && benchmark && out, 'node scripts/ab-smoke.mjs <dsh-bin.js> <sample-benchmark.json> <new-dir>')
const seen = []
let overrides = 0
const impact = process.argv.includes('--impact')
const server = createServer(async (req, res) => {
  let s = ''
  for await (const part of req) s += part
  const body = JSON.parse(s || '{}')
  const system = JSON.stringify(body.system || '')
  const messages = JSON.stringify(body.messages || [])
  const b = system.includes('CANDIDATE_MODE')
  const active = system.includes('BASE_MODE') || b
  const followup = messages.includes('tool_result')
  if (active && !followup) seen.push(b ? 'B' : 'A')
  const write = active && !b && !followup && messages.includes('插件定位')
  const text = impact
    ? messages.includes('EVAL-INSTRUCTION')
      ? overrides-- > 0
        ? '收到'
        : 'OK'
      : messages.includes('skill 工具')
        ? body.tools?.some((t) => t.name === 'skill')
          ? '有'
          : '无'
        : '收到'
    : messages.includes('动物名称')
      ? b
        ? '{"animal":"cat"}'
        : 'cat'
      : '收到'
  const msg = {
    id: 'msg_01',
    type: 'message',
    role: 'assistant',
    content: [],
    model: body.model,
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 15, output_tokens: 0 },
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  function emit(type, data) {
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n')
  }
  emit('message_start', { message: msg })
  emit('content_block_start', {
    index: 0,
    content_block: write
      ? { type: 'tool_use', id: 'call_local', name: 'write', input: {} }
      : { type: 'text', text: '' },
  })
  emit('content_block_delta', {
    index: 0,
    delta: write
      ? {
          type: 'input_json_delta',
          partial_json: JSON.stringify({ file_path: 'probe.txt', content: 'local fixture' }),
        }
      : { type: 'text_delta', text },
  })
  emit('content_block_stop', { index: 0 })
  emit('message_delta', {
    delta: { stop_reason: write ? 'tool_use' : 'end_turn', stop_sequence: null },
    usage: { output_tokens: 4 },
  })
  emit('message_stop', {})
  res.end()
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
process.env.DEEPSEEK_BASE_URL = 'http://127.0.0.1:' + server.address().port
process.env.DEEPSEEK_API_KEY = 'offline-only'
const patch = (id) => {
  const dir = join(temp, id)
  const candidate = id === 'CANDIDATE_MODE'
  mkdirSync(join(dir, 'eval-sample'), { recursive: true })
  writeFileSync(
    join(dir, 'eval-sample', 'SKILL.md'),
    '---\nname: eval-sample\ndescription: Eval fixture\n---\nPrivate body ' + id,
  )
  const file = join(temp, id + '.yml')
  if (impact) {
    writeFileSync(
      file,
      JSON.stringify([
        { id: 'system-prompt', config: { personaPrefix: 'BASE_MODE' } },
        { id: 'llm-deepseek', config: { baseURL: process.env.DEEPSEEK_BASE_URL } },
        { id: 'skill-filesystem', config: { includeDefaultRoots: false } },
        { id: 'agent-instructions', disabled: !candidate },
        { id: 'tool-skill', disabled: !candidate },
      ]),
    )
    return file
  }
  writeFileSync(
    file,
    '- id: system-prompt\n  config:\n    personaPrefix: ' +
      id +
      '\n- id: llm-deepseek\n  config:\n    baseURL: ' +
      JSON.stringify(process.env.DEEPSEEK_BASE_URL) +
      '\n- id: skill-filesystem\n  config:\n    includeDefaultRoots: false\n    customSkillDirs: [' +
      JSON.stringify(dir) +
      ']\n' +
      (candidate
        ? '- id: agent-default-model\n  config:\n    provider: deepseek-official\n    model: deepseek-v4-pro\n'
        : '- id: agent-instructions\n  disabled: true\n'),
  )
  return file
}

const temp = mkdtempSync(join(tmpdir(), 'ab-smoke-'))
process.env.DSH_TELEMETRY_DISABLED = '1'
let verified = false
try {
  const argv = [
    'ab',
    benchmark,
    '--a',
    patch('BASE_MODE'),
    '--b',
    patch('CANDIDATE_MODE'),
    '--out',
    out,
    '--dsh',
    "'" + process.execPath + "' '" + resolve(bin) + "'",
    '--trials',
    '2',
    '--seed',
    '42',
  ]
  if (impact) argv.push('--affected', '--diagnose')
  if (process.argv.includes('--track')) {
    assert(process.env.DSH_REGRESSION_HOME, 'Use an isolated regression home')
    argv.push('--track', 'local-agent', '--daily', '100')
  }
  if (process.argv.includes('--series')) {
    assert(impact && argv.includes('--track'))
    for (const n of [2, 1]) {
      overrides = n
      const command = [...argv]
      command[command.indexOf('--out') + 1] = out + '-history-' + n
      const code = await new Promise((done, fail) => {
        const child = spawn(process.execPath, [bin, '--profile', 'eval', ...command], {
          stdio: 'inherit',
          windowsHide: true,
        })
        child.once('close', done)
        child.once('error', fail)
      })
      assert.equal(code, 0)
      const report = JSON.parse(readFileSync(join(out + '-history-' + n, 'comparison.json'), 'utf8'))
      assert.equal(report.cases[0].b.filter((r) => r.pass).length, n)
      seen.length = 0
    }
  }
  if (process.argv.includes('--installed')) {
    assert(process.env.DSH_HOME, 'Use an isolated DSH_HOME with the packaged eval profile')
    const code = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [bin, '--profile', 'eval', ...argv], {
        stdio: 'inherit',
        windowsHide: true,
      })
      child.once('error', reject)
      child.once('close', resolve)
    })
    assert.equal(code, 0)
  } else {
    let args
    evalCommand((o) => {
      args = o
    }).parse(argv, { from: 'user' })
    assert.equal(await executeEval(args, internals), 0)
  }
  const report = JSON.parse(readFileSync(join(out, 'comparison.json'), 'utf8'))
  const config = readFileSync(join(out, 'configuration.json'), 'utf8')
  assert.doesNotMatch(
    config,
    /Private body|offline-only|BASE_MODE|CANDIDATE_MODE|Local project instructions|127\.0\.0\.1|[A-Z]:\\\\|DEEPSEEK_API_KEY/,
  )
  const snapshot = JSON.parse(config)
  assert.deepEqual(snapshot.changes, report.configuration)
  if (impact) {
    console.log(
      report.selection.selected,
      report.counts,
      report.diagnosis.map((d) => [d.factor, d.status, d.reason]),
    )
    assert.equal(report.selection.selected, 2)
    assert.equal(report.selection.total, 3)
    assert.equal(report.counts.regressed, 1)
    assert.deepEqual(
      report.diagnosis.map((d) => d.status),
      ['reproduced', 'insufficient'],
    )
    assert.equal(seen.length, 14)
    console.log('14 DSH trials verified with one skipped case and two isolated probes')
  } else {
    assert.equal(snapshot.a.length, 6)
    assert.equal(snapshot.b.length, 6)
    for (const [key, count] of [
      ['request', 6],
      ['include:agent-instructions.state', 6],
      ['eval-sample', 6],
      ['AGENTS.md', 2],
    ]) {
      assert.ok(
        snapshot.changes.some((r) => r.name === key && r.count === count && r.kind !== 'unknown'),
        key,
      )
    }
    assert.ok(snapshot.a[0].snapshot.plugins['include:agent-instructions.version'])
    assert.deepEqual(seen, [...Array(6).fill('A'), ...Array(6).fill('B')])
    assert.deepEqual(report.counts, { improved: 2, regressed: 0, stable: 1, error: 0 })
    const trials = report.cases.flatMap((c) => [...c.a, ...c.b])
    assert.equal(new Set(trials.map((r) => r.workspace)).size, 12)
    for (const r of trials) assert.ok(r.traces.length && r.sha256)
    for (const r of report.cases[0].a) {
      assert.deepEqual(r.tools, ['write'])
      assert.deepEqual(r.diff, ['+ probe.txt'])
    }
    for (const r of report.cases[0].b) {
      assert.deepEqual(r.tools, [])
      assert.deepEqual(r.diff, [])
    }
    console.log('12 real DSH trials verified against local scripted Messages responses')
  }
  verified = true
} finally {
  if (process.argv.includes('--serve') && verified) {
    console.log('Local fixture listening', process.env.DEEPSEEK_BASE_URL)
    await new Promise((done) => process.once('SIGINT', done))
  }
  server.close()
}
