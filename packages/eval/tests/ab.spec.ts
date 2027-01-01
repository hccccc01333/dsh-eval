import { it, expect } from 'vitest'
import { mkdtempSync, writeFileSync, readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { executeEval } from '../src/index.ts'
import { evalCommand, type EvalStartupValues } from '../src/command.ts'
import { loadRunReport } from '../src/report.ts'
import { changes } from '../src/ab.ts'
const script = fileURLToPath(new URL('./fixtures/ab-dsh.mjs', import.meta.url))
function setup(prompts: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'paired-'))
  const out = join(dir, 'experiment')
  const benchmark = join(dir, 'bench.json')
  const a = join(dir, 'a.yml'),
    b = join(dir, 'b.yml')
  writeFileSync(a, 'alpha')
  writeFileSync(b, 'beta')
  const cases = prompts.map((prompt, i) => ({
    id: 'case<' + i + '>',
    prompt,
    timeoutMs: prompt === 'timeout' ? 1800 : 15000,
    expected: {
      behavior: {
        files: { 'note.txt': 'original', 'sub/item': 'original' },
        checks: [{ kind: 'exact', value: prompt === 'seed' ? '42' : i === 1 ? 'beta' : 'alpha' }],
      },
    },
  }))
  writeFileSync(benchmark, JSON.stringify({ name: 'test', model: 'local', cases }))
  let args!: EvalStartupValues
  evalCommand((v) => (args = v)).parse(
    [
      'ab',
      benchmark,
      '--a',
      a,
      '--b',
      b,
      '--out',
      out,
      '--dsh',
      "'" + process.execPath + "' '" + script + "'",
      '--trials',
      '1',
      '--seed',
      '42',
      '--gate',
    ],
    { from: 'user' },
  )
  if (args.kind !== 'ab') throw Error()
  let stderr = ''
  const io = { stdout: { write: () => {} }, stderr: { write: (msg: string) => (stderr += msg) } }
  return {
    out,
    dir,
    args,
    benchmark,
    io,
    stderr: () => stderr,
    report: () => JSON.parse(readFileSync(join(out, 'comparison.json'), 'utf8')),
  }
}
it('plans without launching, skips unrelated work and isolates a regression', async () => {
  const { args, benchmark, out, io, report } = setup(['first', 'second'])
  const bench = JSON.parse(readFileSync(benchmark, 'utf8'))
  bench.cases[0].tags = ['deps:complete', 'dep:plugin:tool-write']
  bench.cases[1].tags = ['deps:complete', 'dep:plugin:other']
  writeFileSync(benchmark, JSON.stringify(bench))
  writeFileSync(args.a, '[{"id":"tool-write","disabled":false}]')
  writeFileSync(args.b, '[{"id":"tool-write","disabled":true}]')
  const config = { ...args, affected: true, diagnose: true, trials: 2 }
  expect(await executeEval({ ...config, out: out + 'plan', plan: true, dsh: 'must-not-run' }, io)).toBe(0)
  expect(JSON.parse(readFileSync(join(out + 'plan', 'selection.json'), 'utf8'))).toMatchObject({
    selected: 1,
    runs: 4,
    maxExtraRuns: 4,
  })
  expect(await executeEval(config, io)).toBe(1)
  expect(report().diagnosis[0].status).toBe('reproduced')
  writeFileSync(args.a, '[{"id":"tool-write","disabled":false,"extra":true}]')
  writeFileSync(args.b, '[{"id":"tool-write","disabled":true,"extra":true}]')
  expect(await executeEval({ ...config, out: out + 'raw' }, io)).toBe(1)
  expect(JSON.parse(readFileSync(join(out + 'raw', 'diagnosis.json'), 'utf8'))[0].status).toBe('lead')
  writeFileSync(args.a, '[{"id":"tool-write","disabled":false}]')
  writeFileSync(args.b, '[{"id":"tool-write","disabled":true}]')
  expect(readFileSync(join(out, 'index.html'), 'utf8')).toContain('已复现')
  expect(await executeEval({ ...config, out: out + 'manual', diagnose: false }, io)).toBe(1)
  bench.cases[0].prompt = 'probe-error'
  writeFileSync(benchmark, JSON.stringify(bench))
  expect(await executeEval({ ...config, out: out + 'failed' }, io)).toBe(2)
  writeFileSync(args.a, '[{"id":"other","disabled":false}]')
  writeFileSync(args.b, '[{"id":"other","disabled":true}]')
  expect(await executeEval({ ...config, out: out + 'unknown', diagnose: true }, io)).toBe(1)
})
it('pairs repetitions and detects opposite changes despite a flat total', async () => {
  const { out, args, io, report } = setup(['changes', 'gain', 'seed'])
  args.trials = 2
  expect(await executeEval(args, io)).toBe(1)
  const data = report()
  expect(data.counts).toEqual({ improved: 1, regressed: 1, stable: 1, error: 0 })
  expect(data.cases[0].a[0]).toMatchObject({
    tools: ['bash'],
    diff: ['+ renamed.txt', '- note.txt', '~ sub/item'],
    pass: true,
  })
  expect(data.cases[2].b.map((r: { pass: boolean }) => r.pass)).toEqual([true, false])
  expect(data.a.sha256).not.toBe(data.b.sha256)
  expect((await loadRunReport(join(out, 'a.json'))).cases).toHaveLength(6)
  const html = readFileSync(join(out, 'index.html'), 'utf8')
  expect(html).toContain('case&lt;0&gt;')
  expect(html).toContain('轨迹 1')
  expect(await executeEval(args, io)).toBe(1)
  expect(report()).toEqual(data)
})
it('distinguishes runtime failures from incorrect behavior and retains evidence', async () => {
  const { out, args, io, report } = setup(['partial', 'error', 'missing', 'timeout', 'disabled'])
  expect(await executeEval(args, io)).toBe(2)
  expect(report().counts.error).toBe(5)
  expect(report().cases[4].a[0].error).toContain('activation failed')
  expect(report().cases[1].a[0]).toMatchObject({ error: 'Error: exit 7', pass: null })
  expect(report().cases[2].b[0].error).toContain('no session')
  expect(report().cases[3].b[0].error).toContain('timeout')
  expect((await loadRunReport(join(out, 'b.json'))).grading).toBeNull()
})
it('uses benchmark defaults and leaves a clean gate open', async () => {
  const { args, io } = setup(['seed'])
  delete args.seed
  delete args.trials
  expect(await executeEval(args, io)).toBe(0)
})
it('rejects unsafe inputs before allocating output', async () => {
  const { args, io, stderr, benchmark } = setup(['changes'])
  delete args.dsh
  expect(await executeEval({ ...args, out: benchmark }, io)).toBe(1)
  expect(await executeEval({ ...args, seed: Number.MAX_SAFE_INTEGER, trials: 2 }, io)).toBe(1)
  expect(await executeEval({ ...args, dsh: ' ' }, io)).toBe(1)
  expect(await executeEval({ ...args, dsh: 'missing-launcher-xyz' }, io)).toBe(2)
  writeFileSync(benchmark, JSON.stringify({ name: 'x', model: 'y', cases: [{ id: 'x', prompt: 'x' }] }))
  expect(await executeEval(args, io)).toBe(1)
  expect(stderr()).toMatch(/requires a headless behavior/)
})
it('does not traverse junctions or a replaced workspace', async () => {
  const { dir, benchmark } = setup(['anything'])
  symlinkSync(dir, join(dir, 'loop'), 'junction')
  expect(await changes(dir, {})).toContain('special loop')
  await expect(changes(benchmark, {})).rejects.toThrow('workspace replaced')
})
