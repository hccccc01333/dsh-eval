import { it, expect, vi } from 'vitest'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { observe, identifier, packageVersion, apply } from '../../shared/capture.js'
import { capture, configurationDiff, configurationText } from '../../src/configuration.ts'
import { renderDashboard } from '../../src/dashboard.ts'
import { loadRunReport } from '../../src/report.ts'
import { apply as client } from '../client.js'

function host() {
  const entries = [
    { options: { id: 'eval-capture' } },
    ...['system-prompt', 'agent-instructions', 'pending'].map((id, i) => ({
      id,
      options: { id, name: 'zod', config: { personaPrefix: 'do not persist me', token: 'secret-abc' } },
      disabled: i === 1,
      fiber: { state: i === 0 ? 2 : 1 },
    })),
  ]
  const services = {
    agentDefaultModel: { currentSelection: () => ({ provider: 'provider', model: 'model' }) },
    skills: {
      snapshot: async () => ({ complete: true, skills: [{ name: 'demo' }, { name: 'bad' }] }),
      get: async (name) => (name === 'bad' ? undefined : { description: 'a', content: 'body-private' }),
    },
  }
  return {
    baseUrl: import.meta.url,
    loader: { entries: () => entries },
    get: (k) => services[k],
    services,
    entries,
  }
}
it('observes only expected fields and records missing or unreadable definitions', async () => {
  const ctx = host()
  const data = await observe(ctx, [import.meta.url])
  expect(data.plugins).toMatchObject({
    'system-prompt.state': 'active',
    'agent-instructions.state': 'disabled',
    'pending.state': null,
  })
  expect(data.plugins['system-prompt.version']).toMatch(/^\d/)
  expect(data.models.default).toBe('provider/model')
  expect(data.skills.demo).toHaveLength(64)
  expect(data.skills.bad).toBeNull()
  expect(JSON.stringify(data)).not.toMatch(/secret-abc|body-private|persist me/)
  for (const value of ['sk-private', 'https://private', 'C:/Users/example', '/Users/name'])
    expect(identifier(value)).toMatch(/^private-/)
  expect(packageVersion('file:///tmp/private.js', [import.meta.url])).toBeNull()
  expect(packageVersion('no-such-package-abc', [import.meta.url])).toBeNull()
  ctx.services.skills.snapshot = async () => ({ complete: false, skills: [] })
  ctx.entries[1].options.config = undefined
  ctx.services.agentDefaultModel = undefined
  expect(await observe(ctx, [])).toMatchObject({
    models: { default: null },
    skills: null,
    instructions: { 'system-prompt': null },
  })
  ctx.services.skills = undefined
  expect((await observe(ctx, [])).skills).toBeNull()
})
it('records once before the first step, tolerating unavailable output', async () => {
  const home = mkdtempSync(join(tmpdir(), 'observe-'))
  vi.stubEnv('DSH_HOME', home)
  try {
    const ctx = host()
    let callback
    ctx.on = (_, fn) => {
      callback = fn
    }
    apply(ctx)
    const next = vi.fn(() => 42)
    expect(await callback({}, next)).toBe(42)
    await callback({}, next)
    expect(JSON.parse(readFileSync(join(home, 'eval-snapshot.json'))).skills.demo).toHaveLength(64)
    apply(ctx)
    expect(await callback({}, next)).toBe(42)
    expect(next).toHaveBeenCalledTimes(3)
  } finally {
    vi.unstubAllEnvs()
  }
})
it('compares runtime requests and normalized project evidence across persisted reports', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'snapshot-'))
  const first = await observe(host(), [import.meta.url])
  writeFileSync(join(dir, 'eval-snapshot.json'), JSON.stringify(first))
  const request = (model) => ({ type: 'request/context', data: { provider: 'host', model } })
  const a = await capture(dir, {
    events: [
      request('a'),
      request('b'),
      {
        type: 'user/message',
        data: {
          source: {
            kind: 'agent-instructions',
            changes: [
              { action: 'unset', path: 'x' },
              { action: 'set', path: 'old/workspace/AGENTS.md', digest: 'private' },
              { action: 'set', path: 'missing' },
            ],
          },
        },
      },
    ],
  })
  expect(a.instructions['AGENTS.md']).toHaveLength(64)
  expect(a.models.request).toBe('host/a')
  const b = await capture(dir, { events: [request('c')] })
  b.plugins['system-prompt.version'] = '99.0.1'
  b.skills.new = 'new'
  b.skills.demo = 'other'
  const run = async (snapshot, name) => {
    const path = join(dir, name)
    writeFileSync(
      path,
      JSON.stringify({
        benchmark: 'sample',
        model: 'm',
        createdAt: 1,
        trials: 1,
        seed: 1,
        pricing: null,
        tempRoot: dir,
        aggregate: null,
        grading: null,
        cases: [{ caseId: 'x', trial: 1, status: 'error', exitCode: 1, timedOut: false, snapshot }],
      }),
    )
    return loadRunReport(path)
  }
  const left = await run(a, 'a.json'),
    right = await run(b, 'b.json')
  const diff = configurationDiff(left, right)
  for (const kind of ['added', 'removed', 'changed', 'unknown'])
    expect(diff.some((x) => x.kind === kind)).toBe(true)
  expect(configurationText(left, right)).toContain('99.0.1')
  expect(renderDashboard([left, right])).toContain('AGENTS.md')
  const old = await run(undefined, 'old.json')
  expect(configurationDiff(old, right).every((x) => x.kind === 'unknown')).toBe(true)
  const complete = await run({ models: {}, plugins: {}, skills: {}, instructions: {} }, 'full.json')
  expect(renderDashboard([complete, complete])).toContain('没有可确认的变化')
})
it('registers a DSH popup and submits only allowlisted offline commands', async () => {
  const command = vi.fn(async (_id, line) => ({
    ok: true,
    value: {
      result: {
        text:
          line === '/regression panel show' ? '{"names":[]}' : line === '/regression demo'
            ? '有效试验通过率 66.7% → 66.7%\n疑似退化  id  1/1 → 0/1\n  a\n表现改善  id  0/1 → 1/1\n  b\n稳定通过  id  1/1 → 1/1\n  c'
            : 'ok',
      },
    },
  }))
  const el = { append() {}, querySelector: () => el, close: vi.fn(), remove: vi.fn(), showModal: vi.fn() }
  vi.stubGlobal('document', { createElement: () => el, body: el })
  let menu
  client({
    effect: (f) => f(),
    commandUi: {
      decorate: (m) => {
        menu = m
      },
    },
    remote: { commands: { execute: command } },
    sessions: { binding: (id) => (id === 'live' ? { session: { command } } : undefined) },
  })
  const session = { sessionId: 'live' }
  expect(menu.available(session)).toBe(true)
  expect(menu.available({})).toBe(false)
  for (const option of await menu.ui.options()) await menu.ui.onSelect(option, session)
  expect(command.mock.calls.map((c) => c[1])).toContain('/regression demo')
  el.onclick()
  el.onclose()
  expect(el.showModal).toHaveBeenCalledTimes(6)
  vi.unstubAllGlobals()
  expect(command).toHaveBeenCalledTimes(6)
  await expect(menu.ui.onSelect({ id: 'run x' }, session)).rejects.toThrow()
  await expect(menu.ui.onSelect({ id: 'list' }, {})).rejects.toThrow()
  for (const result of [{ ok: false }, { ok: true }]) {
    command.mockResolvedValueOnce(result)
    await expect(menu.ui.onSelect({ id: 'demo' }, session)).rejects.toThrow()
  }
})
