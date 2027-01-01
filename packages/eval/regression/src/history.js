import { readdir, realpath, lstat, readFile, mkdir } from 'node:fs/promises'
import { join, relative, isAbsolute, resolve } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { digest, requireThat, save, readJson, recordPath, redact, dshHome } from './common.js'
import { nodes } from './lab-stats.js'
import { mine, parseLog, validateSuite } from './miner.js'

import { observe } from './observe.js'
export async function observationSummary(home, name) {
  const { data } = await collection(home, name)
  const unique = new Map(data.sources.map((s) => [s.hash, s]))
  const days = {},
    counts = { approved: 0, pending: 0, rejected: 0 }
  for (const s of unique.values())
    for (const [date, row] of Object.entries(s.days || {})) {
      const d = (days[date] ??= {})
      for (const [k, n] of Object.entries(row)) d[k] = (d[k] || 0) + n
    }
  for (const item of candidates(data)) counts[decision(data, item).state]++
  return { days, counts, logs: unique.size }
}
const limit = 64 * 1024 * 1024
const format = 'dsh-regression/history-1'

// A collection lives in the personal library. Chat may only scan an explicitly
// selected subtree of DSH sessions. File system paths are reserved for the CLI.
export async function sessionScope(input) {
  const base = await realpath(join(dshHome(), 'sessions'))
  const target = await realpath(resolve(base, input))
  const rel = relative(base, target)
  requireThat(!isAbsolute(rel) && !rel.startsWith('..'), '只能扫描 DSH sessions 目录内的会话')
  return target
}

async function* logs(root, prefix = '') {
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const name = join(prefix, entry.name)
    if (entry.isDirectory()) yield* logs(root, name)
    else if (entry.isFile() && /\.jsonl(?:\.zstd)?$/i.test(name)) yield name
  }
}

async function extract(path, old, passive) {
  const info = await lstat(path, { bigint: true })
  requireThat(info.isFile() && info.size <= limit, '非普通文件或超过 64 MiB')
  const stamp = [passive ? 'observe-1' : 'miner-1', info.ino, info.size, info.mtimeNs, info.ctimeNs].join('-')
  if (old?.stamp === stamp) return old
  const bytes = await readFile(path)
  const raw = /\.zstd$/i.test(path) ? zstdDecompressSync(bytes, { maxOutputLength: limit }) : bytes
  const text = raw.toString('utf8')
  const result = passive ? observe(parseLog(text)) : mine(parseLog(text), true)
  return { stamp, hash: digest(text), ...result }
}

async function collection(home, name) {
  const path = recordPath(home, 'history', name)
  const dir = path.slice(0, -5)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  // Keep one immutable scan revision per change. A review writes only the
  // decision for that ID, never a second copy of every session's evidence.
  const versions = (await readdir(dir)).sort()
  const last = versions.findLast((x) => /^\d{10}\.json$/.test(x))
  const data = last ? await readJson(join(dir, last)) : { format, sources: [], decisions: {} }
  requireThat(data.format === format, '历史库格式错误')
  const revisions = new Map()
  for (const entry of versions) {
    const parts = /^(c-[a-f0-9]{12})-(\d{10})\.json$/.exec(entry)
    if (parts) revisions.set(parts[1], parts[2])
  }
  for (const [id, version] of revisions) {
    data.decisions[id] = await readJson(join(dir, id + '-' + version + '.json'))
  }
  async function commit(id) {
    if (id) {
      const next = String(Number(revisions.get(id) || 0) + 1).padStart(10, '0')
      return save(join(dir, id + '-' + next + '.json'), data.decisions[id])
    }
    const snapshot = { ...data, decisions: {} }
    requireThat(
      Buffer.byteLength(JSON.stringify(snapshot, null, 2)) + 1 <= limit,
      '历史库超过 64 MiB，请缩小范围',
    )
    await save(join(dir, String(Number.parseInt(last || '0', 10) + 1).padStart(10, '0') + '.json'), snapshot)
  }
  return { data, commit }
}

function candidates(data) {
  const index = new Map(),
    seen = new Set()
  for (const source of data.sources) {
    if (seen.has(source.hash)) continue
    seen.add(source.hash)
    for (const { evidence, ...item } of source.candidates) {
      if (!index.has(item.id)) index.set(item.id, { ...item, evidence: [] })
      const result = index.get(item.id)
      result.evidence.push(...evidence.map((e) => ({ ...e, source: source.name })))
    }
  }
  return [...index.values()]
}

export async function scanHistory(home, name, scope, passive = false) {
  const root = await realpath(scope)
  const { data, commit } = await collection(home, name)
  requireThat(!data.root || data.root === digest(root), '历史库已绑定其他目录，请换一个库名')
  const cached = new Map(data.sources.map((item) => [item.name, item]))
  const sources = [],
    errors = []
  let reused = 0
  for await (const file of logs(root)) {
    try {
      const old = cached.get(file)
      const result = await extract(join(root, file), old, passive)
      if (result === old) reused++
      sources.push({ name: file, ...result })
    } catch {
      errors.push('未收录 ' + redact(file) + '（请检查会话格式、大小或权限）')
    }
  }
  if (!data.root || reused !== sources.length || sources.length !== cached.size) {
    data.root = digest(root)
    data.sources = sources
    await commit()
  }
  if (passive) return { reused, skipped: errors.length }
  const count = candidates(data).length
  const changes = sources.reduce((total, source) => total + source.skipped.newDirection, 0)
  return [
    '历史库 @' +
      name +
      ' · 有效日志 ' +
      sources.length +
      '，复用 ' +
      reused +
      '，跳过 ' +
      errors.length +
      '，去重后 ' +
      count +
      ' 条候选',
    '各日志共排除方向变化 ' + changes + ' 次',
    ...errors,
    '逐条审核 review @' + name,
  ].join('\n')
}

const states = { pending: '待审核', approved: '已通过', rejected: '已拒绝' }
function decision(data, item) {
  return (
    data.decisions[item.id] || {
      state: 'pending',
      item: { id: item.id, prompt: item.prompt, checks: item.checks, files: item.files },
    }
  )
}

// Return only the requested page of prompts, never the full log or tool arguments.
export function reviewPage(items, index) {
  const page = Number(index)
  const pages = Math.max(1, Math.ceil(items.length / 10))
  requireThat(Number.isInteger(page) && page > 0 && page <= pages, '页码超出范围')
  return { page, pages, total: items.length, items: items.slice((page - 1) * 10, page * 10) }
}

export async function historyPage(home, name, page) {
  const { data } = await collection(home, name)
  const result = reviewPage(candidates(data), page)
  result.items = result.items.map((item) => {
    const d = decision(data, item)
    return { ...d.item, state: d.state, evidence: item.evidence.slice(0, 1) }
  })
  return result
}

export async function reviewHistory(home, name, [id, action, ...rest]) {
  const { data, commit } = await collection(home, name)
  const all = candidates(data)
  if (!id || /^\d+$/.test(id)) {
    const page = Number(id || 1)
    const pages = Math.max(1, Math.ceil(all.length / 10))
    requireThat(page >= 1 && page <= pages, '页码超出范围')
    return [
      '候选 ' + all.length + ' · 第 ' + page + '/' + pages + ' 页',
      ...all.slice((page - 1) * 10, page * 10).map((c) => {
        const d = decision(data, c)
        return (
          c.id +
          ' ' +
          states[d.state] +
          (d.item.checks.length ? '' : '（需补规则）') +
          ' · ' +
          c.evidence.length +
          ' 处 · ' +
          d.item.prompt.slice(0, 100)
        )
      }),
    ].join('\n')
  }
  const original = all.find((c) => c.id === id)
  requireThat(original, '候选不存在，请先扫描并核对 ID')
  const d = decision(data, original)
  if (action) {
    if (action === 'edit') {
      let patch
      try {
        patch = JSON.parse(rest.join(' '))
      } catch {
        throw new Error('编辑内容必须是 JSON 对象')
      }
      requireThat(
        patch &&
          Object.keys(patch).length &&
          Object.keys(patch).every((key) => ['prompt', 'checks', 'files'].includes(key)),
        '仅支持编辑 prompt、checks 和 files',
      )
      d.item = validateSuite({ format: 'dsh-regression/suite-1', cases: [{ ...d.item, ...patch }] }).cases[0]
      d.state = 'pending'
    } else {
      requireThat(!rest.length && ['approve', 'reject'].includes(action), '请选择 approve、reject 或 edit')
      requireThat(action !== 'approve' || d.item.checks.length, '需补规则，请先 edit 设置 checks')
      d.state = action === 'approve' ? 'approved' : 'rejected'
    }
    data.decisions[id] = d
    await commit(id)
  }
  return (
    states[d.state] +
    '\n' +
    JSON.stringify({ current: d.item, original: original.prompt, evidence: original.evidence }, null, 2)
  )
}

export async function approvedNodes(home, name, selected) {
  const { data } = await collection(home, name)
  const result = []
  for (const c of candidates(data)) {
    const d = decision(data, c)
    if (d.state !== 'approved') continue
    const evidence = c.evidence[0]
    const node = {
      ...d.item,
      key: c.id,
      seq: evidence.userSeq,
      context: '',
      answer: '',
      tools: evidence.tools,
    }
    if (selected === c.id) {
      const source = data.sources.find((s) => s.name === evidence.source)
      // scanHistory binds the canonical path, including on Windows with short-name or junction aliases.
      const base = await realpath(join(dshHome(), 'sessions'))
      const scopes = [
        '.',
        ...(await readdir(base, { withFileTypes: true })).filter((s) => s.isDirectory()).map((e) => e.name),
      ]
      const scope = scopes.find((s) => digest(resolve(base, s)) === data.root)
      if (scope) {
        const file = await sessionScope(join(scope, evidence.source))
        requireThat((await lstat(file)).size <= limit, '日志过大')
        const bytes = await readFile(file)
        const text = (
          /\.zstd$/i.test(file) ? zstdDecompressSync(bytes, { maxOutputLength: limit }) : bytes
        ).toString('utf8')
        requireThat(digest(text) === source.hash, '历史日志已变化，请先重新扫描')
        const n = nodes(parseLog(text), Infinity).find((t) => t.seq === evidence.userSeq)
        requireThat(n, '未能定位原始轮次，请重新扫描')
        Object.assign(node, { context: n.context, answer: n.answer })
      }
    }
    result.push(node)
  }
  return result
}

export async function approvedHistory(home, name, ids = []) {
  const { data } = await collection(home, name)
  const cases = candidates(data)
    .map((c) => decision(data, c))
    .filter((d) => d.state === 'approved')
    .map((d) => d.item)
  requireThat(cases.length, '没有已通过的候选')
  const selected = ids.length ? cases.filter((c) => ids.includes(c.id)) : cases
  requireThat(!ids.length || selected.length === ids.length, '所选 ID 重复、不存在或尚未通过')
  return validateSuite({ format: 'dsh-regression/suite-1', cases: selected })
}

export async function exportBenchmark(input, path, model) {
  const suite = validateSuite(input)
  requireThat(typeof model === 'string' && model.trim(), '请提供模型标识')
  const benchmark = {
    name: 'personal-regression',
    model,
    trials: 2,
    cases: suite.cases.map(({ id, prompt, checks, files }) => ({
      id,
      prompt,
      expected: { behavior: { checks, files } },
    })),
  }
  const { parseBenchmark } = await import('#eval-benchmark')
  try {
    await parseBenchmark(JSON.stringify(benchmark), process.cwd())
  } catch (error) {
    throw new Error('无法等价转换，未生成 Benchmark。' + error.message)
  }
  return '已校验 ' + suite.cases.length + ' 个用例，Benchmark ' + (await save(path, benchmark))
}

export const workflowHelp = [
  'history @库名 <会话目录>    增量扫描，聊天中填写 sessions 子目录或 .',
  'review @库名 [页码或ID] [approve|reject|edit JSON]',
  'publish @库名 <测试集> [ID ...]    仅保存已通过用例到本机',
  'benchmark <测试集> <文档名> <模型标识>    校验并导出 Eval Benchmark',
]

export async function workflow(home, op, args, local) {
  const [a, b, c] = args
  if (op === 'benchmark') {
    requireThat(args.length === 3, workflowHelp[3])
    const input = await readJson(local ? local('suites', a) : a)
    return exportBenchmark(input, local ? local('benchmarks', b) : b, c)
  }
  requireThat(a?.startsWith('@'), '跨会话使用，请明确指定 @库名')
  const name = a.slice(1)
  if (op === 'review') return reviewHistory(home, name, args.slice(1))
  requireThat(b, '请提供会话目录或测试集名称')
  if (op === 'history') return scanHistory(home, name, local ? await sessionScope(b) : b)
  return (
    '已保存到本机 ' +
    (await save(local ? local('suites', b) : b, await approvedHistory(home, name, args.slice(2))))
  )
}
