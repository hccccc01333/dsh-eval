import { readText, readJson } from './common.js'
import { parseLog, mine, approve, describe } from './miner.js'
import { runSuite, showComparison } from './engine.js'
import { fixtureBackend } from './backends.js'

export async function demo() {
  const example = (file) => new URL('../examples/' + file, import.meta.url)
  const review = mine(parseLog(await readText(example('session.jsonl'))))
  const suite = approve(review, ['c-fae034393196', 'c-fcd13762f5d9', 'c-7a8dae22a5fa'])
  const before = await runSuite(suite, fixtureBackend('before', await readJson(example('before.json'))))
  const after = await runSuite(suite, fixtureBackend('after', await readJson(example('after.json'))))
  return { review, suite, before, after, text: describe(review) + '\n\n' + showComparison(before, after) }
}
