import { it, expect } from 'vitest'
import { factors, selectCases, diagnoseCase } from '../../src/impact.ts'
const encode = (x) => Buffer.from(JSON.stringify(x))
const diff = (x, y) => factors(encode(x), encode(y))
const tool = { id: 'tool-write', disabled: true }
const system = { id: 'system-prompt', config: { personaPrefix: 'private text' } }
const skills = { id: 'skill-filesystem', config: { customSkillDirs: ['/dev/samples'] } }
const instructions = { id: 'agent-instructions', disabled: true }
const model = { id: 'agent-default-model', config: { model: 'b' } }
const bench = {
  cases: [
    {
      id: 'p',
      tags: ['deps:complete', 'dep:skill:alpha'],
      expected: { behavior: { files: { 'sub/AGENTS.md': 'a' } } },
    },
    {
      id: 'q',
      tags: ['deps:complete', 'dep:plugin:tool-write'],
      expected: { behavior: { files: { file: 'text' } } },
    },
  ],
}
it('builds independent literal variants, refusing expressions, reordering or provider changes', () => {
  expect(diff([tool, tool], [])).toEqual([])
  expect(diff([tool, system], [system, tool])).toEqual([])
  expect(factors(Buffer.from('- id: custom\n  config: !!js x'), encode([]))).toEqual([])
  expect(
    diff([], [{ id: 'agent-default-model', config: { provider: 'alt' } }, model].slice(0, 1))[0].variant,
  ).toBeUndefined()
  const edits = diff([], [system, tool, model, skills])
  expect(edits).toHaveLength(4)
  edits.forEach((e, i) => expect(JSON.parse(e.variant)).toEqual([[system, tool, model, skills][i]]))
  expect(diff([system, tool], [])).toHaveLength(2)
  expect(diff([{ id: 'system-prompt' }], [system])[0].variant).toBeDefined()
  expect(diff([system], [system])).toEqual([])
  expect(diff([], [{ id: 'unknown', disabled: true }, system]).every((f) => !f.variant)).toBe(true)
})
it('explains declared dependencies and falls back to all cases when they are uncertain', () => {
  const plan = (rows, b = bench) => selectCases(b, diff([], rows), true)
  const ruled = (kind, plugin) =>
    plan([{ id: plugin, disabled: true }], {
      cases: [{ id: 'rule', tags: ['deps:complete'], expected: { behavior: { checks: [{ kind }] } } }],
    }).cases[0].matches
  expect(ruled('no-tools', 'tool-read')).toHaveLength(1)
  expect(ruled('no-write', 'tool-edit')).toHaveLength(1)
  expect(ruled('no-shell', 'tool-pwsh')).toHaveLength(1)
  expect(
    plan([tool], { cases: [{ id: 'unknown', tags: ['deps:complete', 'dep:typo'] }] }).fallback,
  ).toBeTruthy()
  expect(plan([]).fallback).toBeTruthy()
  expect(plan([instructions]).cases.map((c) => c.selected)).toEqual([true, false])
  expect(plan([skills]).cases.map((c) => c.selected)).toEqual([true, false])
  expect(plan([skills], { cases: [bench.cases[1]] }).fallback).toBeTruthy()
  expect(plan([tool], { cases: [{ id: 'x' }] }).fallback).toBeTruthy()
  expect(plan([system]).cases.every((c) => c.selected)).toBe(true)
  expect(
    plan([instructions], { cases: [{ id: 'test', tags: ['deps:complete', 'dep:instructions'] }] }).fallback,
  ).toBe('')
  expect(JSON.stringify(plan([system]))).not.toContain('private text')
})
const empty = { models: {}, plugins: {}, skills: {}, instructions: {} }
function sample(snapshot, pass = true, n = 2) {
  const cases = Array.from({ length: n }, (_, i) => ({
    caseId: 'x',
    trial: i + 1,
    snapshot: { ...empty, ...snapshot },
  }))
  return { run: { cases, trials: n }, evidence: cases.map(() => ({ pass })) }
}
it('requires a controlled change in both the configuration and paired outcomes', () => {
  const base = sample({})
  function result(row, view, origin = base, probe = sample(view, false), candidate = probe) {
    return diagnoseCase(diff([], [row])[0], 'x', origin, probe, origin, candidate).status
  }
  expect(result(system, { instructions: { 'system-prompt': 's' } })).toBe('reproduced')
  expect(result(model, { models: { default: 'm' } })).toBe('insufficient')
  expect(result(model, { models: { default: 'm', request: 'm' } })).toBe('reproduced')
  expect(
    result(instructions, {
      plugins: { 'include:agent-instructions.state': 'active' },
      instructions: { 'AGENTS.md': 'new' },
    }),
  ).toBe('reproduced')
  expect(result(skills, { skills: { s: 'a', t: 'b' } })).toBe('insufficient')
  expect(result(skills, { skills: null })).toBe('insufficient')
  expect(result(skills, { skills: { s: 'a' }, plugins: { unexpected: 'active' } })).toBe('insufficient')
  const one = { skills: { s: 'a' } }
  expect(result(skills, one, sample({}, true, 1), sample(one, false, 1))).toBe('lead')
  expect(result(skills, one, base, sample(one))).toBe('insufficient')
  expect(result(skills, one, base, sample(one, false), base)).toBe('insufficient')
  expect(result(skills, one, base, sample(one, null))).toBe('insufficient')
})
