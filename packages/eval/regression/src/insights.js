import { join } from 'node:path'
import { rename } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { labels as files, recordPath, digest, readJson, requireThat, save, saveText } from './common.js'
import { sessionScope, scanHistory, observationSummary } from './history.js'
import { periods, labels } from './observe.js'
import { demo } from './demo.js'
import { reliability } from './confidence.js'
import { ruleNames } from './miner.js'

const active = new Set()
const settings = (root) => join(root, 'observation.json')
async function read(root) {
  try {
    return await readJson(settings(root))
  } catch (e) {
    if (e.code === 'ENOENT') return { enabled: false }
    throw e
  }
}
export async function collect(root, action = 'tick', path) {
  requireThat(!active.has(root), '正在更新，请稍后刷新')
  active.add(root)
  try {
    let config = await read(root)
    if (action === 'tick' && (!config.enabled || Date.now() - config.at < 300000)) return
    if (action === 'enable') {
      requireThat(path, '请重新选择会话目录')
      config = { enabled: true, path, archive: 'auto-' + digest(path).slice(0, 12) }
    } else if (action === 'pause') config.enabled = false
    else requireThat(['tick', 'refresh'].includes(action) && config.enabled, '请先开启被动评测')
    if (config.enabled) {
      try {
        const stats = await scanHistory(
          join(root, 'library'),
          config.archive,
          await sessionScope(config.path),
          true,
        )
        Object.assign(config, stats, { at: Date.now(), problem: '' })
      } catch (error) {
        if (action !== 'tick') throw error
        config.problem = '无法读取本机会话，请检查目录或权限后重新选择。'
        config.at = Date.now()
      }
    }
    const file = settings(root)
    await rename(await save(file + '.' + randomUUID(), config), file)
  } finally {
    active.delete(root)
  }
}
export function watch(root, report = console.warn) {
  const tick = () => collect(root).catch((e) => report(e.message))
  const timer = setInterval(tick, 300000)
  timer.unref()
  void tick()
  return () => clearInterval(timer)
}
export async function insights(root, profile, now = Date.now()) {
  const config = await read(root)
  const { days, ...review } = config.archive
    ? await observationSummary(join(root, 'library'), config.archive)
    : { days: {}, counts: { pending: 0 } }
  const spans = periods(days, now)
  const cutoff = new Date(now - 6 * 86400000).setUTCHours(0, 0, 0, 0)
  const rows = (profile.records || []).filter((r) => r.at >= cutoff && r.at <= now)
  const good = rows.filter((r) => !r.errors && !r.probeError)
  const last = good.at(-1)
  const series = good.filter((r) => r.group === last.group)
  const week = spans[7]
  const summary = [
    '最近 7 天 · ' + week.timeline[0].day + ' 至 ' + week.timeline.at(-1).day + ' (UTC)',
    (profile.name || '未选择档案') +
      ' · ' +
      rows.length +
      ' 次 A/B，' +
      (rows.length - good.length) +
      ' 次有执行异常。',
    last
      ? '最近有效对照 A ' +
        last.a +
        '% → B ' +
        last.b +
        '%，退化 ' +
        last.regressed +
        ' 例，改善 ' +
        last.improved +
        ' 例。'
      : '本周暂无完整对照，暂不判断能力变化。',
    series.length > 1
      ? '同组 ' +
        series.length +
        ' 次，候选通过率较首次变化 ' +
        Number((last.b - series[0].b).toFixed(1)) +
        ' 个百分点。'
      : '同组至少需要两次有效对照才能比较趋势。',
    config.archive
      ? '会话样本 ' +
        week.turns +
        ' 轮，其中 ' +
        week.signals +
        ' 轮有待核实信号，累计待审 ' +
        review.counts.pending +
        ' 条。'
      : '尚未开启日常会话采集。',
    week.alert
      ? '信号占比较前 7 天上升 ' + week.delta + ' 个百分点，请复核。'
      : '会话信号仅用于筛查，不计入通过率。',
  ]
  const studio = join(root, 'studio')
  const lastStudy = (await files(studio, 'research')).at(-1)
  let research
  if (lastStudy) {
    const { id, rows, winner, title, at, runs } = await readJson(recordPath(studio, 'research', lastStudy))
    research = { id, rows, winner, title, at, runs }
  }
  return { ...config, ...review, spans, labels, summary, now, research }
}
export async function weekly(root, profile) {
  const { summary } = await insights(root, profile)
  return saveText(
    join(root, 'weekly', new Date().toISOString().slice(0, 10) + '-' + randomUUID().slice(0, 8) + '.md'),
    '# DSH Eval · 评测周报\n\n' + summary.join('\n\n') + '\n',
  )
}
export async function sample() {
  const { suite, before, after } = await demo()
  const arm = (report, i) => report.cases[i].results.map((t) => ({ pass: t.status === 'pass' }))
  const cases = suite.cases.map((c, i) => ({ id: c.id, a: arm(before, i), b: arm(after, i) }))
  const quality = reliability(cases)
  const skills = suite.cases.map((c, i) => ({
    name: ruleNames[c.checks[0].kind],
    a: 100 * quality.items[i].left,
    b: 100 * quality.items[i].right,
  }))
  const percent = (key) => Math.round((1000 * skills.reduce((n, s) => n + s[key], 0)) / skills.length) / 10
  return {
    skills,
    a: percent('a'),
    b: percent('b'),
    regressed: quality.losses,
    improved: quality.gains,
    errors: 0,
    quality,
  }
}
