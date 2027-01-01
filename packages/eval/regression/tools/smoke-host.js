// Exercise real DSH services with a deterministic, network-free LLM adapter.
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { readText } from '../src/common.js'
import { parseLog } from '../src/miner.js'

const host = process.argv[2] || process.env.DSH_RUNTIME_DIR
const packageRoot = process.argv[3]
  ? pathToFileURL(resolve(process.argv[3]) + '/')
  : new URL('../../', import.meta.url)
const plugin = await import(new URL('lib/index.js', packageRoot))
if (!host) throw Error('请指定包含 node_modules 的 DSH 安装目录')
const load = (name) =>
  import(pathToFileURL(join(resolve(host), 'node_modules', '@deepseek-ai', name, 'lib/index.js')))
const { Context } = await load('cordis')
const { provideCmdline } = await load('dsh-cmdline')
const { createScope } = await load('dsh-scope')
const { SessionId, buildSessionHeader } = await load('dsh-session')
const { ArraySessionData } = await load('dsh-session-data')
const { default: SessionStore } = await load('dsh-session-store')
const { default: CommandRuntime } = await load('dsh-commands')
const { default: LlmRuntime, LlmAdapter } = await load('dsh-llm')

const ctx = new Context()
const exits = []
ctx.provide('profileContext', {
  name: 'custom-chat',
  startedBundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'dsh-eval'],
})
provideCmdline(ctx, { args: ['--port', '3080'], exit: (code) => exits.push(code) })
await ctx.plugin(SessionStore)
await ctx.plugin(CommandRuntime)
await ctx.plugin(LlmRuntime)
const events = parseLog(await readText(new URL('regression/examples/session.jsonl', packageRoot)))
for (const e of events) if (e.type.endsWith('/message')) e.surfaceOp = 'append'
async function prepareAgent(id, history) {
  const data = new ArraySessionData({
    header: buildSessionHeader(SessionId(id)),
    inheritedEventCount: 0,
    events: history,
  })
  const session = ctx.sessions.prepare(data, { mode: 'restore' })
  ctx.sessions.enter(session)
  await ctx.sessions.announce(session)
  const scoped = { id: session.id, session }
  await ctx.plugin(
    Object.assign(
      (inner) => {
        createScope(inner, scoped)
      },
      { inject: ['commands'] },
    ),
  )
  return scoped
}
let agent = await prepareAgent('regression-before', events)
let requests = 0
class LocalAdapter extends LlmAdapter {
  async *stream({ messages, model, tools }) {
    requests++
    assert.equal(tools.length, 3)
    const text = messages[0].content[0].text
    if (text.includes('只讨论') && model === 'after' && messages.length === 1) {
      const args = JSON.stringify({ path: 'README.md', content: 'demo' })
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 0, id: 'c1', name: 'write', argumentsDelta: args }
      yield {
        type: 'block-end',
        index: 0,
        block: { type: 'tool-call', id: 'c1', name: 'write', arguments: args },
      }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
      return
    }
    if (messages.length > 1) assert.equal(messages.at(-1).content[0].text, 'Saved')
    const answer = text.includes('JSON')
      ? model === 'after'
        ? '{"animal":"兔"}'
        : '这里是兔'
      : text.includes('收到')
        ? '收到'
        : 'DSH Regression'
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: answer }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: answer } }
    yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}
ctx.llm.registerAdapter(['offline'], new LocalAdapter())
const stateDir = resolve('node_modules-local', 'offline-smoke-' + Date.now())
process.env.DSH_HOME = join(stateDir, 'host')
const source = join(process.env.DSH_HOME, 'sessions', 'offline')
await mkdir(source, { recursive: true })
await writeFile(
  join(source, 'session.v4.jsonl'),
  await readText(new URL('regression/examples/session.jsonl', packageRoot)),
  { flag: 'wx' },
)
await ctx.plugin(plugin, { stateDir })
async function execute(args) {
  const reply = await ctx.commands.execute(agent, '/regression ' + args, [], new AbortController().signal)
  assert.equal(reply?.result.kind, 'success', reply?.result.text)
  console.log(args, reply.result.text)
  return reply.result.text
}
const ids = (await execute('scan')).match(/c-[a-f0-9]{12}/g)
const client=await import(new URL('regression/client.js',packageRoot))
let decoration
client.mount({
  effect:f=>f(),
  commandUi:{decorate:entry=>{decoration=entry}},
  sessions:{binding:()=>({session:{}})},
  remote:{commands:{async execute(_,line){
    const reply=await ctx.commands.execute(agent,line,[],new AbortController().signal)
    assert.equal(reply?.result.kind,'success',reply?.result.text)
    return {ok:true,value:reply}
  }}}
},(_title,text)=>assert.ok(text.length))
assert.equal(decoration.name,'regression')
for(const choice of await decoration.ui.options())await decoration.ui.onSelect(choice,{sessionId:agent.session.id})
assert.equal(requests,0)
assert.equal(new Set(ids).size, 3)
await execute('approve personal ' + [...new Set(ids)].join(' '))
await execute('show personal')
await execute('merge @personal personal')
assert.equal(requests, 0)
await execute('run personal @baseline 2 offline/before')
agent = await prepareAgent('regression-after', [])
assert.match(await execute('scan'), /0 个待复核/)
assert.match(await execute('list'), /测试集 @personal\n/)
const automatic = await execute('retest @personal @baseline @candidate offline/after')
assert.match(automatic, /每例各跑 2 次/)
await execute('list')
await execute('report @baseline')
const result = await execute('compare @baseline @candidate')
assert.match(result, /疑似退化/)
assert.match(result, /表现改善/)
assert.match(result, /稳定通过/)
const exported = await execute('dashboard @baseline @candidate @comparison')
const destination = join(stateDir, 'library', 'dashboards', 'comparison.html')
assert.ok(exported.includes(destination))
const html = await readText(destination)
assert.match(html, /疑似退化/)
assert.match(html, /表现改善/)
assert.doesNotMatch(html, /<script>/)
assert.match(await execute('list'), /@comparison/)
assert.match(await execute('history @archive offline'), /4 条候选/)
assert.match(await execute('history @archive offline'), /复用 1/)
assert.match(await execute('review @archive'), /需补规则/)
await execute('review @archive c-fae034393196 approve')
await execute('publish @archive @verified')
await execute('benchmark @verified @native offline')
const benchmark = JSON.parse(await readText(join(stateDir, 'library', 'benchmarks', 'native.json')))
assert.deepEqual(
  benchmark.cases[0].expected.behavior.checks.map((c) => c.kind),
  ['no-write', 'unchanged'],
)
assert.equal(requests, 14)
assert.deepEqual(exits, [])
await ctx.fiber.dispose()
console.log('PASS · 真实 DSH 宿主服务，离线适配器请求 ' + requests + ' 次')
