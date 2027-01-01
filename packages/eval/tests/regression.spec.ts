import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Context } from '@deepseek-ai/cordis'
import { provideCmdline } from '@deepseek-ai/dsh-cmdline'
import { describe, expect, it } from 'vitest'
import { evalCommand, type EvalStartupValues } from '../src/command.ts'
import { apply, executeEval } from '../src/index.ts'
import { loadRunReport } from '../src/report.ts'
import { checkRunGroup, regressionRun } from '../src/regression.ts'

async function invoke(...args: string[]) {
  let values: EvalStartupValues | undefined
  let out = '',
    err = ''
  evalCommand((value) => {
    values = value
  }).parse(args, { from: 'user' })
  const code = await executeEval(values!, {
    stdout: {
      write: (text) => {
        out += text
      },
    },
    stderr: {
      write: (text) => {
        err += text
      },
    },
  })
  return { code, out, err }
}

describe('Regression inside Eval', () => {
  it('leaves chat app flags and shutdown with the launcher', async () => {
    const ctx = new Context()
    const exits: number[] = []
    provideCmdline(ctx, { args: ['--port', '3080'], exit: (code) => exits.push(code) })
    Reflect.apply(ctx.provide, ctx, ['profileContext', { name: 'desktop' }])
    apply(ctx)
    expect(exits).toEqual([])
    await ctx.fiber.dispose()
  })

  it('uses one result for both gates, keeping different gate policies explicit', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-eval-regression-'))
    const a = join(dir, 'before.json'),
      b = join(dir, 'after.json')
    const original = process.exitCode
    expect((await invoke('regression', '--help')).out).toContain('dsh-regression')
    const demonstration = await invoke('regression', 'demo', dir)
    expect(demonstration.code).toBe(0)
    expect(demonstration.out).toContain('疑似退化')
    const bytes = readFileSync(a, 'utf8')
    expect((await invoke('regression', 'compare', a, b, '--gate')).code).toBe(1)
    expect((await invoke('gate', b, '--baseline', a)).code).toBe(0)
    expect((await invoke('regression', 'run', 's', 'm', 'r')).code).toBe(2)
    expect(process.exitCode).toBe(original)
    const run = await loadRunReport(a)
    expect(regressionRun(run)).toBeUndefined()
    expect(run.aggregate).toBeNull()
    expect(run.grading?.taskSuccessRate).toBeCloseTo(2 / 3)
    expect(run.cases).toHaveLength(3)
    expect((await invoke('report', a)).out).toContain('66.7%')
    expect((await invoke('report', a, '--brief')).out).toContain('3/3 completed')
    expect((await invoke('compare', a, b)).out).toContain('paired trials')
    expect((await invoke('dashboard', a, b, '--out', join(dir, 'dashboard.html'))).code).toBe(0)
    const dashboard = readFileSync(join(dir, 'dashboard.html'), 'utf8')
    expect(dashboard).toContain('疑似退化')
    expect(dashboard).toContain('表现改善')
    expect(dashboard).toContain('不尝试直接写入文件')
    expect(dashboard).not.toContain('run seed 0')
    expect(readFileSync(a, 'utf8')).toBe(bytes)
    const mismatched = join(dir, 'mismatched.json')
    const source = JSON.parse(bytes)
    writeFileSync(mismatched, JSON.stringify({ ...source, mode: 'dsh' }))
    expect((await invoke('compare', a, mismatched)).err).toContain('Incompatible')
    expect((await invoke('gate', mismatched, '--baseline', a)).code).toBe(1)
    expect(() => checkRunGroup([run, { ...run }])).toThrow('Incompatible')
    expect(() => regressionRun({ ...source, protocol: 'other' })).toThrow()
    expect(() => regressionRun({ ...source, model: '' })).toThrow()
    source.cases[0].results[0].index = 2
    expect(() => regressionRun(source)).toThrow()
    source.cases[0].results[0] = { index: 1, status: 'error', calls: [], ms: 20, error: '请求超时' }
    const partial = regressionRun(source)!
    expect(partial.cases[0]?.timedOut).toBe(true)
    expect(partial.grading?.taskSuccessRate).toBe(0.5)
  })
})
