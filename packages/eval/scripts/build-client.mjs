// DSH Web evaluates a classic browser script, not an ESM entry.
import { readFileSync, writeFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const source = readFileSync(new URL('../regression/client.js', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})
const bundle = `window.__ModuleLoader__.load({
  id: 'dsh-eval',
  factory: require => {
    const exports = {}
    ${outputText}
    return { ...exports, apply: ctx => exports.apply(ctx, require("react")) }
  },
  meta: () => ({stylesheets:{}})
})`
let registration
runInNewContext(bundle, {
  window: {
    __ModuleLoader__: {
      load(module) {
        registration = module
      },
    },
  },
})
const plugin = registration.factory((id) => {
  if (id !== 'react') throw Error('Unexpected dependency ' + id)
  return {}
})
let entry
plugin.apply({
  effect() {},
  slots: {
    inject(name) {
      entry = name
    },
  },
})
if (registration.id !== 'dsh-eval' || entry !== 'sidebar.session.action')
  throw Error('Invalid DSH browser entry')
writeFileSync(new URL('../lib/client.js', import.meta.url), bundle)
