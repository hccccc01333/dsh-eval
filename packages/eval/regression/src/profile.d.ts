import type { EvalStartupValues } from 'dsh-eval/src/command.ts'
import type { EvalIo } from 'dsh-eval/src/index.ts'
export function track(options: Extract<EvalStartupValues, { kind: 'ab' }>, io: EvalIo, root?: string): Promise<number>
