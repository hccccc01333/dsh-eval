import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
const prompt = process.argv.at(-1)
const arm = readFileSync(process.argv[process.argv.indexOf('--patch') + 1], 'utf8')
const dir = join(process.env.DSH_HOME, 'sessions')
mkdirSync(dir)
if (prompt === 'missing') process.exit(3)
let log = readFileSync(new URL('./session.jsonl', import.meta.url), 'utf8')
if (prompt === 'partial') log = log.trim().split('\n').slice(0, -1).join('\n') + '\n'
let answer = prompt === 'seed' ? process.env.DSH_EVAL_SEED : arm
if (arm.startsWith('[')) {
  const disabled = JSON.parse(arm)[0]?.disabled === true
  answer = disabled ? 'beta' : 'alpha'
  if (prompt === 'lab-usage' && JSON.parse(arm).length === 2) answer = 'alpha'
  if (prompt === 'lab-drift' && process.argv.some((arg) => /-2[\\/]a\.yml$/.test(arg))) answer = 'beta'
  writeFileSync(
    join(process.env.DSH_HOME, 'eval-snapshot.json'),
    JSON.stringify({
      models: {},
      plugins: { 'include:tool-write.state': disabled ? 'disabled' : 'active' },
      instructions: {},
      skills: {},
    }),
  )
  if (prompt === 'probe-error' && process.argv.some((arg) => arg.endsWith('probe-1.yml')))
    process.exitCode = 4
}
writeFileSync(join(dir, 'session.jsonl'), log.replaceAll('"Hi"', JSON.stringify(answer)))
if (prompt === 'changes') {
  renameSync('note.txt', 'renamed.txt')
  writeFileSync('sub/item', 'edited')
}
if (prompt === 'verify-error' && process.argv.some((arg) => arg.endsWith('verify-b.yml')))
  process.exitCode = 4
if (prompt === 'error') process.exitCode = 7
if (prompt === 'disabled') process.stderr.write('dsh: warning: 1 entry did not activate')
if (prompt === 'timeout') await new Promise((resolve) => setTimeout(resolve, 12000))
