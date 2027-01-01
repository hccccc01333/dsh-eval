import { profileCommand, profileHelp } from './src/profile.js'
import { join, resolve, basename } from 'node:path'
import { lstat } from 'node:fs/promises'
import { parseLog, mine, approve, describe, mergeSuites } from './src/miner.js'
import { showRun, showComparison, runSuite, overview, compare } from './src/engine.js'
import { fixtureBackend, apiBackend } from './src/backends.js'
import { demo } from './src/demo.js'
import { defaultHome } from './src/common.js'
import { workflow, workflowHelp } from './src/history.js'
import { readText, readJson, save, requireThat, redact } from './src/common.js'

const help = [
  'DSH Eval · 行为回归测试',
  '使用 dsh --profile eval regression 或 dsh-regression 加以下子命令',
  '  demo [新输出目录]',
  ...workflowHelp,
  ...profileHelp,
  '  scan <DSH会话.jsonl> <review.json>',
  '  approve <review.json> <suite.json> <用例ID> ...',
  '  merge <新测试集.json> <测试集1.json> <测试集2.json> ...',
  '  fixture <suite.json> <模拟响应.json> <报告.json> [重复次数]',
  '  run <suite.json> <模型名> <报告.json> [重复次数] --live',
  '  report <报告.json>',
  '  compare <基准.json> <候选.json> [--gate]',
  '报告也可直接交给 Eval 的 report、compare、dashboard 和 gate。',
  'run --live、档案复测和持续检测可能调用模型并产生用量。',
].join('\n')
async function main([op, ...args], status) {
  const [a, b, c, d] = args
  switch (op) {
    case 'profile':
      return profileCommand(defaultHome(), args, status)
    case 'history':
    case 'review':
    case 'publish':
    case 'benchmark':
      return workflow(join(defaultHome(), 'library'), op, args)
    case undefined:
    case '-h':
    case '--help':
    case 'help':
      return help
    case 'demo': {
      requireThat(args.length <= 1, help)
      const result = await demo()
      if (a) {
        for (const k of ['review', 'suite', 'before', 'after']) await save(join(a, k + '.json'), result[k])
      }
      return result.text + (a ? '\n输出目录 ' + resolve(a) : '')
    }
    case 'scan': {
      requireThat(args.length === 2, help)
      const r = mine(parseLog(await readText(a)))
      return describe(r) + '\n复核文件 ' + (await save(b, r))
    }
    case 'approve': {
      requireThat(args.length >= 3, help)
      const set = approve(await readJson(a), args.slice(2))
      return '已选 ' + set.cases.length + ' 例，保存于 ' + (await save(b, set))
    }
    case 'merge': {
      requireThat(args.length >= 3, help)
      const set = mergeSuites(await Promise.all(args.slice(1).map(readJson)))
      return '合并去重后共 ' + set.cases.length + ' 例，保存于 ' + (await save(a, set))
    }
    case 'fixture':
    case 'run': {
      const live = op === 'run'
      requireThat(!live || args.at(-1) === '--live', help)
      const n = args.length - Number(live)
      requireThat(n === 3 || n === 4, help)
      const set = await readJson(a)
      const provider = live ? apiBackend(b) : fixtureBackend(basename(b), await readJson(b))
      try {
        await lstat(c)
        throw new Error('已有同名文件，未运行')
      } catch (e) {
        if (e.code !== 'ENOENT') throw e
      }
      const result = await runSuite(set, provider, n === 4 ? Number(d) : 1)
      await save(c, result)
      if (overview(result).errors) status.code = 2
      return showRun(result)
    }
    case 'report':
      requireThat(args.length === 1, help)
      return showRun(await readJson(a))
    case 'compare': {
      requireThat(args.length === 2 || (args.length === 3 && c === '--gate'), help)
      const left = await readJson(a),
        right = await readJson(b)
      const text = showComparison(left, right)
      if (c === '--gate') {
        const rows = compare(left, right).transitions
        if (rows.some((r) => r.change === 'inconclusive')) status.code = 2
        else if (rows.some((r) => r.change === 'drop')) status.code = 1
      }
      return text
    }
    default:
      throw new Error(help)
  }
}
// Never set a host process's exitCode when invoked as a library.
export async function runRegression(argv, io) {
  const status = { code: 0 }
  try {
    const text = await main(argv, status)
    io.stdout.write(text.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, ' ') + '\n')
    return status.code
  } catch (e) {
    io.stderr.write(redact(e.message) + '\n')
    return 2
  }
}
