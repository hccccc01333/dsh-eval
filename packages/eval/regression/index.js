import { watch, collect, insights, weekly, sample } from './src/insights.js'
import { auditSuite } from './src/confidence.js'
import { panelCommand, startMonitor } from './src/profile.js'
import { join } from 'node:path'
import {
  dshHome,
  defaultHome,
  digest,
  labels,
  readJson,
  recordPath,
  requireThat,
  save,
  saveText,
  redact,
} from './src/common.js'
import { approve, describe, mine, mergeSuites, validateSuite, ruleNames } from './src/miner.js'
import { showRun, showComparison, runSuite, retestTrials } from './src/engine.js'
import { dshBackend } from './src/backends.js'
import { demo } from './src/demo.js'
import { readdir } from 'node:fs/promises'
import { workflow, workflowHelp, sessionScope, scanHistory, reviewPage, historyPage } from './src/history.js'

export const name = 'eval-regression'
export const inject = ['commands', 'llm']
const help = [
  'DSH Eval · 行为回归测试',
  '/regression panel    查看个人能力档案，复测和持续检测可能产生用量',
  '/regression demo [看板名]    离线演示，指定名称时保存 HTML',
  '/regression scan [页码]    检查本会话，列出待复核样例',
  ...workflowHelp.map((line) => '/regression ' + line),
  '/regression approve 测试集名 样例ID ...    保存选中的样例',
  '/regression list    查看本会话及个人库里的测试集、报告和看板',
  '/regression merge @合集名 测试集名 ...    在个人库保存副本或去重合并',
  '/regression show 测试集名    复核将发送的任务和检查项',
  '/regression run 测试集名 报告名 [次数] [提供方/模型]    实测并计费',
  '/regression retest 测试集名 基准报告名 新报告名 [提供方/模型]    按基准次数实测并比较，会计费',
  '/regression report 报告名    查看成绩',
  '/regression compare 基准报告名 新报告名    逐项比较',
  '/regression dashboard 基准报告名 新报告名 看板名    离线生成 HTML',
  '普通名称仅本会话可用。加 @ 的名称在本机同一 DSH 数据目录的会话间共用。',
  'run 和 retest 调用模型，默认沿用本会话最近一次模型。每例每次最多 4 次请求。',
].join('\n')

function route(events, requested) {
  if (requested) {
    const p = requested.indexOf('/')
    requireThat(p > 0 && p < requested.length - 1, '指定模型请使用 provider/model 格式')
    return { provider: requested.slice(0, p), model: requested.slice(p + 1) }
  }
  const latest = events.findLast(
    (e) => e.type === 'assistant/message' && e.data?.message?.source?.kind === 'model',
  )
  return latest?.data?.message?.source || {}
}

export async function dispatch(ctx, config, { agent, rawInput = '', signal }) {
  const [op, ...args] = rawInput.trim().split(/\s+/)
  if (!op || op === 'help') return help
  if (op === 'demo' && !args.length) return (await demo()).text
  const session = agent.session
  requireThat(session?.id, '仅可在会话中执行')
  const root = config.stateDir || defaultHome()
  const dir = join(root, 'sessions', digest(String(session.id)).slice(0, 24))
  const library = join(root, 'library')
  const location = (label) => (label?.startsWith('@') ? library : dir)
  const file = (kind, label) => recordPath(location(label), kind, label?.replace(/^@/, ''))
  const list = async (kind) =>
    [...(await labels(dir, kind)), ...(await labels(library, kind)).map((n) => '@' + n)].join('、') || '暂无'
  const snapshot = () => session.snapshotEvents()
  const suite = async (label) => validateSuite(await readJson(file('suites', label)))
  const report = (label) => readJson(file('runs', label))
  const dashboard = async (name, before, after) => {
    const target = file('dashboards', name)
    const { renderRegressionDashboard } = await import('#eval-dashboard')
    const path = await saveText(target, renderRegressionDashboard(before, after))
    return '已保存离线看板，可在浏览器打开。分享前请检查任务摘要。\n' + path
  }
  // The workbench reads typed summaries. Mutations use the same validators and locks as chat.
  if (op === 'studio') {
    const { studio } = await import('./src/studio.js')
    return JSON.stringify(
      await studio(
        { ctx, config, root, dir, library, sessionId: session.id, signal, snapshot },
        JSON.parse(decodeURIComponent(args[0])),
      ),
    )
  }
  if (op === 'work') {
    const [view, key, page] = args
    const folders = async (base) => {
      try {
        return (await readdir(base, { withFileTypes: true }))
          .filter((e) => e.isDirectory())
          .map((e) => e.name)
          .sort()
      } catch (error) {
        if (error.code === 'ENOENT') return []
        throw error
      }
    }
    if (view === 'sample') return JSON.stringify(await sample())
    if (view === 'weekly') return weekly(root, JSON.parse(await panelCommand(root, ['show', key])))
    if (view === 'sources' || view === 'scan' || view === 'observe') {
      const scopes = ['.', ...(await folders(join(dshHome(), 'sessions')))].map((path) => ({
        path,
        name: 'history-' + digest(path).slice(0, 12),
      }))
      if (view === 'observe') {
        requireThat(['enable', 'pause', 'refresh'].includes(key), '未知操作')
        await collect(root, key, scopes.find((s) => s.name === page)?.path)
        return 'ok'
      }
      if (view === 'scan') {
        const scope = scopes.find((s) => s.name === key)
        requireThat(scope, '会话目录已变化，请刷新')
        return scanHistory(library, key, await sessionScope(scope.path))
      }
      const archives = (await folders(join(library, 'history'))).filter((n) =>
        /^[a-zA-Z0-9][\w-]{0,47}$/.test(n),
      )
      return JSON.stringify({ scopes, archives })
    }
    if (view === 'review') return JSON.stringify(await historyPage(library, key, page))
    if (view === 'inbox') return JSON.stringify(reviewPage(mine(snapshot()).candidates, key))
    if (view === 'suite') {
      const set = await suite(key)
      return JSON.stringify({ ...set, audit: auditSuite(set.cases) })
    }
    if (view === 'trials') return String(retestTrials(await suite(key), await report(page)))
    requireThat(view === 'catalog', '未知工作台操作')
    const all = async (kind) =>
      [...(await labels(dir, kind)), ...(await labels(library, kind)).map((n) => '@' + n)].filter((n) =>
        /^@?[a-zA-Z0-9][\w-]{0,47}$/.test(n),
      )
    const current = route(snapshot())
    return JSON.stringify({
      suites: await all('suites'),
      reports: await all('runs'),
      dashboards: await all('dashboards'),
      benchmarks: await all('benchmarks'),
      rules: ruleNames,
      model: current.provider ? current.provider + '/' + current.model : '',
    })
  }
  switch (op) {
    case 'panel': {
      const profile = JSON.parse(await panelCommand(root, args))
      profile.insights = await insights(root, profile).catch(() => ({
        problem: '无法读取被动评测记录，请检查本机档案。',
      }))
      return JSON.stringify(profile)
    }
    case 'history':
    case 'review':
    case 'publish':
    case 'benchmark': {
      const edit = rawInput.trim().match(/^review\s+\S+\s+\S+\s+edit\s+([\s\S]+)$/)
      return workflow(library, op, edit ? [...args.slice(0, 3), edit[1]] : args, file)
    }
    case 'demo': {
      requireThat(args.length === 1, '用法 /regression demo [看板名]')
      const example = await demo()
      return example.text + '\n' + (await dashboard(args[0], example.before, example.after))
    }
    case 'dashboard': {
      requireThat(args.length === 3, '用法 /regression dashboard 基准报告名 新报告名 看板名')
      return dashboard(args[2], await report(args[0]), await report(args[1]))
    }
    case 'list':
      return (
        '测试集 ' +
        (await list('suites')) +
        '\n报告 ' +
        (await list('runs')) +
        '\n看板 ' +
        (await list('dashboards')) +
        '\nBenchmark ' +
        (await list('benchmarks')) +
        '\n会话目录 ' +
        dir +
        '\n个人库 @ ' +
        library
      )
    case 'scan': {
      const review = mine(snapshot())
      const page = Number(args[0] || 1)
      const pages = Math.max(1, Math.ceil(review.candidates.length / 10))
      requireThat(Number.isInteger(page) && page >= 1 && page <= pages, '页码范围为 1 到 ' + pages)
      const items = { ...review, candidates: review.candidates.slice((page - 1) * 10, page * 10) }
      return (
        describe(items) +
        (pages > 1 ? '\n总计 ' + review.candidates.length + ' 例，第 ' + page + '/' + pages + ' 页。' : '') +
        (items.candidates.length
          ? '\n请复核原文并确认可交给模型，再按 ID 保存。例如 /regression approve suite1 ' +
            items.candidates[0].id
          : '')
      )
    }
    case 'approve': {
      const [label, ...ids] = args
      const approved = approve(mine(snapshot()), ids)
      await save(file('suites', label), approved)
      return '已保存 ' + approved.cases.length + ' 例。运行前用 /regression show ' + label + ' 查看。'
    }
    case 'merge': {
      const [label, ...sources] = args
      requireThat(sources.length >= 1 && sources.length <= 100, '请给出新名称及 1 至 100 个已确认的测试集')
      const combined = mergeSuites(await Promise.all(sources.map(suite)))
      await save(file('suites', label), combined)
      return '已去重保存 ' + combined.cases.length + ' 例。运行前用 /regression show ' + label + ' 查看。'
    }
    case 'show': {
      const set = await suite(args[0])
      const current = route(snapshot())
      return (
        set.cases
          .map(
            (c) =>
              c.id +
              '  ' +
              c.prompt +
              '\n  ' +
              c.checks.map((r) => ruleNames[r.kind] + (r.value ? '「' + r.value + '」' : '')).join('、'),
          )
          .join('\n') +
        '\n默认模型 ' +
        (current.provider ? current.provider + '/' + current.model : '未确定') +
        '\n仅发送任务与虚拟工具返回值。启动实测会产生模型用量，例如 /regression run ' +
        args[0] +
        ' base 1'
      )
    }
    case 'report':
      return showRun(await report(args[0]))
    case 'compare':
      return showComparison(await report(args[0]), await report(args[1]))
    case 'run':
    case 'retest': {
      const repeat = op === 'retest'
      const [label, second, third, requested] = args
      const runName = repeat ? third : second
      requireThat(
        runName,
        repeat
          ? '用法 /regression retest 测试集名 基准报告名 新报告名 [提供方/模型]'
          : '用法 /regression run 测试集名 报告名 [次数] [提供方/模型]',
      )
      requireThat(args.length <= 4, '命令参数过多')
      const path = file('runs', runName)
      requireThat(
        !(await labels(location(runName), 'runs')).some(
          (x) => x.toLowerCase() === runName.replace(/^@/, '').toLowerCase(),
        ),
        '报告名已存在，请使用新名称',
      )
      const set = await suite(label)
      const baseline = repeat ? await report(second) : undefined
      const trials = repeat ? retestTrials(set, baseline) : Number(third ?? 1)
      const { provider, model } = route(snapshot(), requested)
      const result = await runSuite(set, dshBackend(ctx.llm, provider, model), trials, signal)
      await save(path, result)
      const summary = repeat ? showComparison(baseline, result) : showRun(result)
      const next = repeat
        ? '\n生成看板 /regression dashboard ' + second + ' ' + runName + ' review'
        : '\n按此基准复测会产生用量 /regression retest ' + label + ' ' + runName + ' next'
      return summary + '\n已保存 ' + runName + '，详见 ' + path + next
    }
    default:
      throw new Error(help)
  }
}

export function apply(ctx, config = {}) {
  ctx.effect?.(() => {
    const root = config.stateDir || defaultHome(),
      stop = startMonitor(root),
      end = watch(root)
    return () => {
      stop()
      end()
    }
  }, 'DSH Eval monitor')
  const running = new Set()
  ctx.commands.register({
    name: 'regression',
    description: 'DSH Eval · 提取纠正记录、复测行为与查看对照报告',
    recordInput: false,
    input: {
      hint: 'panel | demo | history | review | publish | benchmark | scan | approve | merge | list | show | run | retest | report | compare | dashboard',
    },
    async handler(invocation) {
      const id = 'session:' + invocation.agent.session.id
      const [action, , second, third] = invocation.rawInput.trim().split(/\s+/)
      const output = action === 'retest' ? third : second
      const shared = output?.startsWith('@') ? 'library:' + output.toLowerCase() : undefined
      const live = action === 'run' || action === 'retest'
      if (live && running.has(id)) return { kind: 'error', text: '本会话已有评测运行中' }
      if (live && shared && running.has(shared)) return { kind: 'error', text: '个人库已有同名评测运行中' }
      if (live) running.add(id)
      if (live && shared) running.add(shared)
      try {
        return { kind: 'success', text: await dispatch(ctx, config, invocation) }
      } catch (e) {
        return {
          kind: 'error',
          text: invocation.signal?.aborted
            ? '评测已取消'
            : e.code === 'ENOENT'
              ? '找不到记录，请运行 /regression list'
              : redact(e.message),
        }
      } finally {
        if (live) running.delete(id)
        if (live && shared) running.delete(shared)
      }
    },
  })
}
