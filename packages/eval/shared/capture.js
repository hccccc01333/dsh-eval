// Loaded by file URL inside the measured DSH process. No imports from the
// evaluator or a second Cordis runtime. Never serialize registry objects.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const digest = (value) => createHash('sha256').update(value).digest('hex')
export function identifier(value) {
  return /^[a-zA-Z0-9@][a-zA-Z0-9@._:/+-]{0,119}$/u.test(value) &&
    !/:\/|\/\/|(?:^|[-_:])(?:sk|token|key|secret|password|bearer|ghp)[-_]|[a-z0-9]{32}/iu.test(value)
    ? value
    : 'private-' + digest(value).slice(0, 16)
}
export function packageVersion(name, bases) {
  const pkg = name.match(/^(?:@[\w.-]+\/)?[\w-][\w.-]*(?=\/|$)/u)?.[0]
  if (!pkg) return null
  for (const base of bases) {
    try {
      const path = createRequire(base).resolve(pkg + '/package.json')
      const info = JSON.parse(readFileSync(path, 'utf8'))
      if (info.name === pkg && typeof info.version === 'string') return identifier(info.version)
    } catch {
      /* Built-ins and private exports can lack package metadata. */
    }
  }
  return null
}
export async function observe(ctx, bases) {
  const plugins = Object.create(null)
  const models = Object.create(null)
  const instructions = Object.create(null)
  for (const entry of ctx.loader.entries()) {
    if (entry.options.id === 'eval-capture') continue
    const id = identifier(entry.id)
    const name = entry.options.name
    plugins[id + '.state'] = entry.disabled ? 'disabled' : entry.fiber?.state === 2 ? 'active' : null
    plugins[id + '.module'] = identifier(name)
    plugins[id + '.version'] = packageVersion(name, bases)
    if (entry.options.id === 'system-prompt' && !entry.disabled) {
      const text = entry.options.config?.personaPrefix
      instructions['system-prompt'] = typeof text === 'string' ? digest(text) : null
    }
  }
  const model = ctx.get('agentDefaultModel')?.currentSelection()
  models.default = model ? identifier(model.provider) + '/' + identifier(model.model) : null
  let skills = null
  try {
    const reg = ctx.get('skills')
    const options = { cwd: process.cwd(), signal: AbortSignal.timeout(4000) }
    const view = await reg.snapshot(options)
    const values = Object.create(null)
    for (const { name } of view.skills) {
      const key = identifier(name)
      try {
        const skill = await reg.get(name, options)
        values[key] = digest(JSON.stringify([skill.description, skill.content, skill.invocation]))
      } catch {
        values[key] = null
      }
    }
    if (view.complete) skills = values
  } catch {
    /* No registry or incomplete discovery. */
  }
  return { plugins, models, skills, instructions }
}
export function apply(ctx) {
  let started = false
  ctx.on('agent/pre-step', async (_, next) => {
    if (!started) {
      started = true
      try {
        const data = await observe(ctx, [
          new URL('package.json', ctx.baseUrl),
          pathToFileURL(process.argv[1]),
        ])
        writeFileSync(join(process.env.DSH_HOME, 'eval-snapshot.json'), JSON.stringify(data), {
          flag: 'wx',
          mode: 0o600,
        })
      } catch {
        /* An unavailable observation must never interrupt the turn. */
      }
    }
    return next()
  })
}
