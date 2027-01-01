/** Subset consumed by the Eval adapter after validating the complete run. */
export interface RegressionReport {
  format: 'dsh-regression/run-1'
  mode: 'fixture' | 'api' | 'dsh'
  provider: string
  model: string
  suiteHash: string
  created: string
  trials: number
  cases: {
    id: string
    results: ({ index: number } & ({ status: 'error'; error: string } | { status: 'pass' | 'fail' }))[]
  }[]
}
export function isRegressionReport(value: unknown): value is RegressionReport
export function retestTrials(suite: { cases: { id: string }[] }, baseline: unknown): number
export const changeLabels: Record<ReturnType<typeof compare>['transitions'][number]['change'], string>
export function compare(
  a: RegressionReport,
  b: RegressionReport,
): {
  transitions: {
    id: string
    change: 'drop' | 'gain' | 'stable' | 'flaky' | 'inconclusive' | 'failed-both'
    topic: string
    before: number
    after: number
    reason: string
  }[]
}
