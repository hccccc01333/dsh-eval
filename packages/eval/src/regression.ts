import { compare, isRegressionReport, type RegressionReport } from '../regression/src/engine.js'
import { aggregateGrading } from './runner.ts'
import {identifier} from '../shared/capture.js'
import type { EvalRun, EvalTrialResult } from './types.ts'

/** Project a virtual run in memory, keeping the original file as the only record.
 * There is no headless trace, token breakdown, pricing or reproducible model seed.
 * Keep the trace metrics absent. The zero seed follows the external import convention.
 */
export function regressionRun(input: unknown): EvalRun | undefined {
  if (!isRegressionReport(input)) return undefined
  const cases = input.cases.flatMap(({ id, results }) =>
    results.map((row): EvalTrialResult => {
      const base = { caseId: id, trial: row.index, exitCode: null, timedOut: false,
        snapshot:{ models:{selected:identifier(input.provider)+'/'+identifier(input.model)}, plugins:null, skills:null, instructions:null },
      }
      if (row.status === 'error') {
        return { ...base, status: 'error', timedOut: row.error === '请求超时', error: row.error }
      }
      return {
        ...base,
        status: 'completed',
        grade: { taskSuccess: row.status === 'pass', toolSelectionAccuracy: null },
      }
    }),
  )
  const key = JSON.stringify([input.mode, input.suiteHash, input.trials, input.cases.map((c) => c.id).sort()])
  const run: EvalRun = {
    benchmark: 'regression/' + input.mode,
    benchmarkSha256: input.suiteHash,
    model: input.provider + '/' + input.model,
    createdAt: Date.parse(input.created),
    trials: input.trials,
    seed: 0,
    pricing: null,
    tempRoot: '',
    cases,
    aggregate: null,
    grading: aggregateGrading(cases.filter((row) => row.status === 'completed')),
  }
  imports.set(run, { key, source: input })
  return run
}

// Scope provenance to validated imports. A native report can have any benchmark
// name, including "regression/fixture", without turning into a regression run.
const imports = new WeakMap<EvalRun, { key: string; source: RegressionReport }>()

export function checkRunGroup(runs: readonly EvalRun[]): void {
  if (new Set(runs.map((run) => imports.get(run)?.key)).size > 1) {
    throw new Error(
      'Incompatible regression reports. Use the same suite, trial count, cases and execution mode.',
    )
  }
}

export function regressionChanges(a: EvalRun, b: EvalRun) {
  checkRunGroup([a, b])
  const original = imports.get(a)
  if (!original) return undefined
  return compare(original.source, imports.get(b)!.source).transitions
}

export function isVirtualRun(run: EvalRun): boolean {
  return imports.has(run)
}
