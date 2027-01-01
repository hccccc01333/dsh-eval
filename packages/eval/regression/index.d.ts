import type { Context } from '@deepseek-ai/cordis'

export const name: 'eval-regression'
export const inject: string[]
export interface RegressionConfig {
  stateDir?: string
  studioLauncher?: string[]
}
export interface RegressionInvocation {
  agent: { session: { id: string, snapshotEvents(): readonly unknown[] } }
  rawInput?: string
  signal?: AbortSignal
}
export function apply(ctx: Context, config?: RegressionConfig): void
export function dispatch(ctx: Context, config: RegressionConfig, invocation: RegressionInvocation): Promise<string>
