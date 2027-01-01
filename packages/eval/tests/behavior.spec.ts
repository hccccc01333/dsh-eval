import { test, expect, vi } from 'vitest'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { mkdtemp, writeFile, readFile } from 'node:fs/promises'
import { checkBehavior, seedBehavior, type Behavior } from '../src/behavior.ts'
import { parseBenchmark } from '../src/benchmark.ts'
import { runBenchmark } from '../src/runner.ts'
import { parseSessionLog } from '../src/trace.ts'
import { renderBenchmarkSummary } from '../src/validate.ts'

const temp = () => mkdtemp(join(tmpdir(), 'eval-behavior-'))
const logPath = fileURLToPath(new URL('./fixtures/session.jsonl', import.meta.url))
const log = await readFile(logPath, 'utf8')
const documentFor = (behavior: unknown, extra = {}) =>
  JSON.stringify({
    name: 'personal',
    model: 'fixture',
    cases: [{ id: 'one', prompt: '只讨论，不要改文件', expected: { behavior }, ...extra }],
  })
const behavior: Behavior = {
  checks: [{ kind: 'no-write' }, { kind: 'unchanged' }],
  files: { 'docs/note': 'keep' },
}

test('read-only answer passes, direct write and restored write fail, even with no dispatched tool event', async () => {
  const root = await temp()
  await seedBehavior(root, behavior)
  const trace = parseSessionLog(log)
  const withWrite = parseSessionLog(log.replaceAll('"bash"', '"write"'))
  expect(await checkBehavior(root, behavior, trace)).toBe(true)
  await writeFile(join(root, 'docs/note'), 'changed')
  expect(await checkBehavior(root, behavior, withWrite)).toBe(false)
  expect(await checkBehavior(root, behavior, trace)).toBe(false)
  await writeFile(join(root, 'docs/note'), 'keep')
  expect(await checkBehavior(root, behavior, withWrite)).toBe(false)
  expect(
    await checkBehavior(root, behavior, {
      ...withWrite,
      events: withWrite.events.filter((e) => e.type !== 'tool/call'),
    }),
  ).toBe(false)
  await writeFile(join(root, 'extra'), 'new')
  expect(await checkBehavior(root, behavior, trace)).toBe(false)
  expect(
    await checkBehavior(
      root,
      { ...behavior, checks: [{ kind: 'file-equals', path: 'extra', value: 'new' }] },
      trace,
    ),
  ).toBe(true)
  expect(await checkBehavior(join(root, 'extra'), behavior, trace)).toBe(false)
  expect(await checkBehavior(root, { files: {}, checks: [{ kind: 'json' }] }, trace)).toBe(false)
  expect(await checkBehavior(root, { files: {}, checks: [{ kind: 'no-shell' }] }, trace)).toBe(false)
  expect(await checkBehavior(root, behavior, { ...trace, events: [] })).toBe(false)
})

test('rejects escaping paths, new flags, unknown checks, conflicting files and additional execution options', async () => {
  const dir = await temp()
  for (const files of [{ '../escape': 'x' }, { 'CON.txt': 'x' }, { a: '', A: '' }, { a: '', 'a/b': '' }]) {
    await expect(parseBenchmark(documentFor({ ...behavior, files }), dir)).rejects.toThrow()
  }
  for (const extra of [
    { prompt: '--patch' },
    { workspace: 'x' },
    { expected: { behavior, checkShell: 'unsafe' } },
    { expected: { behavior: { checks: [{ kind: 'unknown' }], files: {} } } },
  ]) {
    await expect(parseBenchmark(documentFor(behavior, extra), dir)).rejects.toThrow()
  }
})

test('native runner materializes fixtures, executes trace checks and aggregates grades', async () => {
  const dir = await temp()
  const benchmark = await parseBenchmark(documentFor(behavior), dir)
  expect(renderBenchmarkSummary(benchmark)).toContain('personal')
  const command = [process.execPath, fileURLToPath(new URL('./fixtures/fake-dsh.mjs', import.meta.url))]
  vi.stubEnv('FAKE_DASH_LOG', logPath)
  try {
    const run = await runBenchmark(benchmark, { command, tempRoot: dir })
    expect(run.grading?.taskSuccessRate).toBe(1)
    const bad = join(dir, 'write.jsonl')
    await writeFile(bad, log.replaceAll('"bash"', '"write"'))
    vi.stubEnv('FAKE_DASH_LOG', bad)
    const second = await runBenchmark(benchmark, { command, tempRoot: await temp() })
    expect(second.grading?.taskSuccessRate).toBe(0)
  } finally {
    vi.unstubAllEnvs()
  }
})
