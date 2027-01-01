import { load, JSON_SCHEMA } from 'js-yaml'
import { z } from 'zod'
import type { Benchmark, EvalRun } from './types.ts'
import { configurationDiff } from './configuration.ts'

// Only literal, independently replaceable settings can become runnable probes.
// Never evaluate Cordis expressions or infer a patch from text in a trace.
const literal = z.union([z.boolean(), z.number(), z.string(), z.array(z.string())])
const id = z.string().regex(/^[a-zA-Z][\w-]*$/u)
const patch = z.array(
  z.object({ id, disabled: z.boolean().optional(), config: z.record(id, literal).optional() }).strict(),
)
type Row = z.infer<typeof patch>[number]
type Factor = {
  name: string
  plugin: string
  scope: 'global' | 'plugin' | 'skills' | 'unknown'
  variant?: Buffer
}

function parse(bytes: Buffer) {
  const rows = patch.parse(load(bytes.toString('utf8'), { schema: JSON_SCHEMA }))
  const keys = rows.map((r) => r.id)
  if (new Set(keys).size !== keys.length) throw Error('duplicate plugin')
  return rows
}

export function factors(a: Buffer, b: Buffer): Factor[] {
  try {
    const left = parse(a),
      right = parse(b)
    // Preserve row order: reordering plugins can itself change execution.
    const names = new Set([...left, ...right].map((r) => r.id))
    const common = (rows: Row[], others: Row[]) =>
      rows.filter((r) => others.some((o) => o.id === r.id)).map((r) => r.id)
    if (JSON.stringify(common(left, right)) !== JSON.stringify(common(right, left))) return []
    const result: Factor[] = []
    for (const plugin of names) {
      const x = left.find((r) => r.id === plugin),
        y = right.find((r) => r.id === plugin)
      const fields = new Set([
        'disabled',
        ...Object.keys(x?.config ?? {}).map((k) => 'config.' + k),
        ...Object.keys(y?.config ?? {}).map((k) => 'config.' + k),
      ])
      for (const field of fields) {
        const key = field.slice(7)
        const get = (r: Row | undefined) => (field === 'disabled' ? r?.disabled : r?.config?.[key])
        if (JSON.stringify(get(x)) === JSON.stringify(get(y))) continue
        const name = plugin + '.' + field
        const scope =
          plugin === 'agent-default-model' || plugin === 'system-prompt'
            ? 'global'
            : name === 'skill-filesystem.config.customSkillDirs'
              ? 'skills'
              : field === 'disabled' && (plugin.startsWith('tool-') || plugin === 'agent-instructions')
                ? 'plugin'
                : 'unknown'
        const factor: Factor = { name, plugin, scope }
        result.push(factor)
        if (
          ![
            'agent-default-model.config.model',
            'system-prompt.config.personaPrefix',
            'skill-filesystem.config.customSkillDirs',
          ].includes(name) &&
          scope !== 'plugin'
        )
          continue
        const rows = structuredClone(left)
        let target = rows.find((r) => r.id === plugin)
        if (!target) {
          target = { id: plugin }
          rows.push(target)
        }
        if (field === 'disabled') {
          if (y?.disabled === undefined) delete target.disabled
          else target.disabled = y.disabled
        } else {
          target.config ??= {}
          if (get(y) === undefined) delete target.config[key]
          else target.config[key] = get(y)!
        }
        factor.variant = Buffer.from(JSON.stringify(rows, null, 2) + '\n')
      }
    }
    // Never cross different credential/provider contexts for a diagnostic.
    if (result.some((f) => f.scope === 'unknown' || f.name === 'agent-default-model.config.provider'))
      for (const f of result) delete f.variant
    return result
  } catch {
    return []
  }
}

export function selectCases(bench: Benchmark, changes: Factor[], affected: boolean) {
  const reasons = bench.cases.map((c) => {
    const tags = c.tags ?? []
    const rules = c.expected?.behavior?.checks?.map((r) => r.kind) ?? []
    const hits = changes.filter(
      (f) =>
        f.scope === 'global' ||
        (f.plugin.startsWith('tool-') &&
          (rules.includes('no-tools') ||
            (/^tool-(?:bash|pwsh|shell)$/u.test(f.plugin) && rules.includes('no-shell')) ||
            (/^tool-(?:write|edit|apply-patch)$/u.test(f.plugin) &&
              rules.some((k) => ['no-write', 'file-equals', 'unchanged'].includes(k))))) ||
        tags.includes('dep:plugin:' + f.plugin) ||
        (f.scope === 'skills' && tags.some((t) => t.startsWith('dep:skill:'))) ||
        (f.plugin === 'agent-instructions' &&
          (tags.includes('dep:instructions') ||
            Object.keys(c.expected!.behavior!.files).some((p) =>
              /(^|\/)(AGENTS|CLAUDE)(\.local)?\.md$/iu.test(p),
            ))),
    )
    const complete =
      tags.includes('deps:complete') &&
      tags.every(
        (tag) => !tag.startsWith('dep:') || /^dep:(?:instructions|(?:plugin|skill):[\w-]+)$/u.test(tag),
      )
    return { id: c.id, complete, matches: hits.map((f) => f.name) }
  })
  const fallback = !affected
    ? '未开启筛选'
    : !changes.length
      ? '补丁相同或无法安全拆分'
      : changes.some((f) => f.scope === 'unknown')
        ? '存在未知配置依赖'
        : reasons.some((r) => !r.complete)
          ? '用例依赖声明不完整'
          : !reasons.some((r) => r.matches.length)
            ? '没有可靠匹配'
            : ''
  return {
    fallback,
    changes: changes.map((f) => ({ name: f.name, isolatable: !!f.variant })),
    cases: reasons.map((r) => ({ ...r, selected: !!fallback || !!r.matches.length })),
  }
}

export type Verdict = 'reproduced' | 'lead' | 'insufficient'
type Sample = { run: EvalRun; evidence: { pass: boolean | null; sha256: string | undefined }[] }

export function diagnoseCase(
  factor: Factor,
  caseId: string,
  control: Sample,
  probe: Sample,
  original: Sample,
  candidate: Sample,
) {
  const slice = (s: Sample) => ({ ...s.run, cases: s.run.cases.filter((c) => c.caseId === caseId) })
  const values = (s: Sample) => s.evidence.filter((_, i) => s.run.cases[i]!.caseId === caseId)
  const changes = configurationDiff(slice(control), slice(probe))
  const relevant = (r: (typeof changes)[number]) => {
    if (factor.plugin === 'agent-default-model')
      return r.group === 'models' && ['default', 'request'].includes(r.name)
    if (factor.plugin === 'system-prompt') return r.group === 'instructions' && r.name === 'system-prompt'
    if (factor.scope === 'skills') return r.group === 'skills'
    return (
      (r.group === 'plugins' && r.name.split(':').at(-1) === factor.plugin + '.state') ||
      (factor.plugin === 'agent-instructions' && r.group === 'instructions' && r.name !== 'system-prompt')
    )
  }
  const drift = (s: Sample, t: Sample) =>
    configurationDiff(slice(s), slice(t)).filter((r) => r.kind !== 'unknown')
  const delta = drift(control, probe)
  const actual = delta.filter(relevant)
  const missing = [...changes, ...configurationDiff(slice(original), slice(candidate))].some(
    (r) => r.kind === 'unknown' && (r.name === '*' || relevant(r)),
  )
  const confirmed = actual.some(
    (r) =>
      r.count === control.run.trials &&
      (factor.plugin !== 'agent-default-model' || r.name === 'request') &&
      (factor.scope !== 'plugin' || r.group === 'plugins'),
  )
  const unstable = drift(original, control).length > 0 || drift(candidate, probe).some(relevant)
  const a = values(control),
    b = values(probe)
  const verdict = (status: Verdict, reason: string) => ({
    caseId,
    factor: factor.name,
    status,
    reason,
    control: a,
    probe: b,
    changes,
  })
  if ([...a, ...b].some((r) => r.pass === null)) return verdict('insufficient', '复测执行错误')
  if (
    !confirmed ||
    missing ||
    unstable ||
    delta.length !== actual.length ||
    (factor.scope === 'skills' && actual.length !== 1)
  )
    return verdict('insufficient', '未确认单一变化，或运行环境发生漂移')
  if (
    a.length >= 2 &&
    a.every((r) => r.pass) &&
    b.every((r) => !r.pass) &&
    values(original).every((r) => r.pass) &&
    values(candidate).every((r) => !r.pass)
  )
    return verdict('reproduced', '原对照与单因素复测均逐轮从通过变为失败')
  if (a.filter((r) => r.pass).length > b.filter((r) => r.pass).length)
    return verdict('lead', '单因素下降，重复次数或一致性不足')
  return verdict('insufficient', '该因素单独变化未复现退化')
}
