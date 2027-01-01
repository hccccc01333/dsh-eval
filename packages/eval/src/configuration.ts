import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { identifier, digest } from '../shared/capture.js'
import type { EvalRun, EvalTrace } from './types.ts'

const token = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[\w@.:/+~-]+$/u)
const group = z.record(token, token.nullable()).nullable()
export const snapshotSchema = z
  .object({ models: group, plugins: group, skills: group, instructions: group })
  .strict()
export type Snapshot = z.infer<typeof snapshotSchema>
const fields = ['models', 'plugins', 'skills', 'instructions'] as const
export const titles = { models: '模型路由', plugins: '插件', skills: 'Skill', instructions: '指令' }
const empty: Snapshot = { models: null, plugins: null, skills: null, instructions: null }
const projected = z.object({
  kind: z.literal('agent-instructions'),
  changes: z.array(z.object({ action: z.string(), path: z.string(), digest: z.string().optional() })),
})

export async function capture(home: string, trace: Pick<EvalTrace, 'events'>): Promise<Snapshot> {
  let snapshot: Snapshot
  try {
    snapshot = snapshotSchema.parse(JSON.parse(await readFile(join(home, 'eval-snapshot.json'), 'utf8')))
  } catch {
    snapshot = { ...empty }
  }
  const routes = new Set<string>()
  const instructions: Record<string, string | null> = {}
  for (const event of trace.events) {
    if (event.type === 'request/context') {
      routes.add(identifier(event.data.provider) + '/' + identifier(event.data.model))
    }
    if (event.type === 'user/message') {
      const source = projected.safeParse(event.data.source)
      if (!source.success) continue
      for (const change of source.data.changes) {
        if (change.action !== 'set') continue
        const relative = change.path.replaceAll('\\', '/').split('/workspace/').at(-1)!
        instructions[identifier(relative)] = change.digest ? digest(change.digest) : null
      }
    }
  }
  const models = snapshot.models ?? {}
  models.request = [...routes][0] ?? null
  for (const route of [...routes].slice(1)) models['additional.' + digest(route).slice(0, 12)] = route
  return {
    ...snapshot,
    models,
    instructions: snapshot.instructions === null ? null : { ...snapshot.instructions, ...instructions },
  }
}

export function configurationDiff(a: EvalRun, b: EvalRun) {
  const key = (item: EvalRun['cases'][number]) => JSON.stringify([item.caseId, item.trial])
  const index = (run: EvalRun) => new Map(run.cases.map((item) => [key(item), item.snapshot]))
  const left = index(a),
    right = index(b)
  const rows = new Map<
    string,
    {
      group: keyof Snapshot
      name: string
      before: string | null
      after: string | null
      kind: 'added' | 'removed' | 'changed' | 'unknown'
      count: number
    }
  >()
  for (const id of new Set([...left.keys(), ...right.keys()])) {
    for (const group of fields) {
      const x = left.get(id)?.[group],
        y = right.get(id)?.[group]
      const keys = x && y ? new Set([...Object.keys(x), ...Object.keys(y)]) : ['*']
      for (const name of keys) {
        const before = x && Object.hasOwn(x, name) ? x[name] : undefined
        const after = y && Object.hasOwn(y, name) ? y[name] : undefined
        if (name !== '*' && before != null && before === after) continue
        const kind =
          name === '*' || before === null || after === null
            ? 'unknown'
            : before === undefined
              ? 'added'
              : after === undefined
                ? 'removed'
                : 'changed'
        const k = JSON.stringify([group, name, before, after, kind])
        const row = rows.get(k)
        if (row) row.count++
        else rows.set(k, { group, name, before: before ?? null, after: after ?? null, kind, count: 1 })
      }
    }
  }
  return [...rows.values()]
}
export function configurationText(a: EvalRun, b: EvalRun) {
  const rows = configurationDiff(a, b)
  return [
    '',
    '## Configuration changes',
    '',
    ...rows.map(
      (r) => '- ' + [r.group, r.name, r.kind, r.before ?? '?', '→', r.after ?? '?', '×' + r.count].join(' '),
    ),
    '',
  ].join('\n')
}
