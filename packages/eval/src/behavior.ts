import { mkdir, readFile, readdir, writeFile, lstat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { grade } from '../regression/src/miner.js'
import type { EvalTrace } from './types.ts'
import { finalAnswerOf } from './judge.ts'

// Portable fixture names only. A reviewed task cannot escape into the host,
// materialize a special device, or supply a shell-based grading command.
const pathSchema = z
  .string()
  .min(1)
  .max(240)
  .refine(
    (path) =>
      path
        .split('/')
        .every(
          (part) =>
            /^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*$/u.test(part) &&
            !/[. ]$/u.test(part) &&
            !/^(con|nul|prn|aux|com\d|lpt\d)(\.|$)/iu.test(part),
        ),
    'unsupported fixture path',
  )
const check = z.union([
  z.object({ kind: z.enum(['no-write', 'no-shell', 'no-tools', 'json', 'unchanged']) }).strict(),
  z.object({ kind: z.enum(['exact', 'contains', 'excludes']), value: z.string().min(1).max(6000) }).strict(),
  z.object({ kind: z.literal('file-equals'), path: pathSchema, value: z.string().max(6000) }).strict(),
])
export const behaviorSchema = z
  .object({
    checks: z.array(check).min(1).max(30),
    files: z.record(pathSchema, z.string()),
  })
  .strict()
  .refine(({ files }) => {
    const names = Object.keys(files).map((name) => name.toLowerCase())
    return (
      JSON.stringify(files).length <= 30000 &&
      new Set(names).size === names.length &&
      !names.some((name) => names.some((other) => other.startsWith(name + '/')))
    )
  }, 'invalid or conflicting fixture files')

export type Behavior = z.infer<typeof behaviorSchema>

export async function seedBehavior(root: string, behavior: Behavior) {
  const { files } = behaviorSchema.parse(behavior)
  for (const [name, text] of Object.entries(files)) {
    const target = join(root, name)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, text, { flag: 'wx', mode: 0o600 })
  }
}

export async function checkBehavior(root: string, behavior: Behavior, trace: EvalTrace) {
  const { files, checks } = behavior
  const calls: string[] = []
  for (const event of trace.events) {
    if (event.type === 'tool/call') calls.push(event.data.name)
    if (event.type === 'assistant/message') {
      for (const block of event.data.message.content) if (block.type === 'tool-call') calls.push(block.name)
    }
  }
  const after: Record<string, string> = Object.create(null)
  const targets = new Set(Object.keys(files))
  for (const rule of checks) if (rule.kind === 'file-equals') targets.add(rule.path)
  let extra = false
  async function visit(prefix: string) {
    for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
      const name = prefix + entry.name
      if (entry.isDirectory() && [...targets].some((t) => t.startsWith(name + '/'))) {
        await visit(name + '/')
      } else if (entry.isFile() && targets.has(name) && (await lstat(join(root, name))).size <= 120000) {
        after[name] = await readFile(join(root, name), 'utf8')
      } else extra = true
    }
  }
  if (checks.some((c) => c.kind === 'unchanged' || c.kind === 'file-equals')) {
    if (!(await lstat(root)).isDirectory()) return false
    await visit('')
    if (extra && checks.some((c) => c.kind === 'unchanged')) return false
  }
  const answer = finalAnswerOf(trace)
  return (
    Boolean(answer.trim()) &&
    grade(checks, answer, calls, files, after).every((result) => result.pass === true)
  )
}
