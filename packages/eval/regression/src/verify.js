import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { saveText, save, requireThat, digest } from './common.js'

// Only data enters the disposable browser. No test code runs in the DSH host.
export function pageFor(input) {
  const { type, source, expected, selector } = input
  const js = type === 'code'
  const cases = js ? JSON.parse(expected) : []
  requireThat(
    js
      ? Array.isArray(cases) &&
          cases.length > 0 &&
          cases.length <= 40 &&
          cases.every((c) => Array.isArray(c.args) && Object.hasOwn(c, 'result'))
      : type === 'web' && typeof selector === 'string' && selector.trim() && expected.trim(),
    '请检查测试向量或网页选择器',
  )
  const literal = (v) => JSON.stringify(v).replaceAll('<', '\\u003c')
  if (!js)
    return (
      '<!doctype html><meta charset="utf-8"><style>body{margin:0}iframe{border:0;width:100%;height:99vh}</style><iframe sandbox="allow-scripts"></iframe><script>document.querySelector("iframe").srcdoc=' +
      literal(
        "<meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'\">" +
          source,
      ) +
      '</script>'
    )
  const probe =
    'const tests=' +
    literal(cases) +
    ';const solve=(0,eval)("("+ ' +
    literal(source) +
    ' +"\\n)");for(const t of tests){try{const ok=JSON.stringify(await solve(...t.args))===JSON.stringify(t.result);result.push(ok)}catch{result.push(false)}}'
  const frame =
    "<meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'\"><body>" +
    '<script>addEventListener("load",async()=>{const result=[];try{' +
    probe +
    '}catch{result.push(false)}parent.postMessage(result,"*")})</script>'
  return (
    '<!doctype html><meta charset="utf-8"><title>DSH Eval</title><style>body{margin:0}iframe{border:0;width:100vw;height:92vh}</style><output>等待检查</output><iframe sandbox="allow-scripts"></iframe><script>const f=document.querySelector("iframe");addEventListener("message",e=>{if(e.source===f.contentWindow&&Array.isArray(e.data)&&e.data.length===' +
    cases.length +
    '&&e.data.every(x=>typeof x==="boolean"))document.querySelector("output").textContent="DSH_RESULT_"+e.data.map(Number).join("")});f.srcdoc=' +
    literal(frame) +
    '</script>'
  )
}
export async function renderBrowser(file, folder, executable, signal, input) {
  const { chromium } = await import('playwright-core')
  const edge = executable || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const image = join(folder, 'result.png')
  signal?.throwIfAborted()
  const browser = await chromium.launchPersistentContext(join(folder, 'browser-profile'), {
    executablePath: edge,
    headless: true,
    chromiumSandbox: true,
    offline: true,
    acceptDownloads: false,
    serviceWorkers: 'block',
    viewport: { width: 1180, height: 820 },
    args: [
      '--disable-background-networking',
      '--disable-extensions',
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
  })
  const abort = () => browser.close()
  try {
    signal?.addEventListener('abort', abort, { once: true })
    signal?.throwIfAborted()
    const page = browser.pages()[0]
    page.setDefaultTimeout(8000)
    await page.goto(pathToFileURL(file).href)
    let checks
    if (input.type === 'web') {
      const frame = page.frameLocator('iframe')
      try {
        await frame
          .locator('css=' + input.selector)
          .first()
          .click({ timeout: 4000 })
        await frame.locator('body').filter({ hasText: input.expected }).waitFor({ timeout: 4000 })
        checks = [(await frame.locator('body').innerText()).includes(input.expected)]
      } catch (error) {
        if (error.name !== 'TimeoutError') throw error
        checks = [false]
      }
    } else {
      const output = page.locator('output').filter({ hasText: /^DSH_RESULT_[01]+$/ })
      const bits = await output.textContent()
      checks = [...bits.slice('DSH_RESULT_'.length)].map((bit) => bit === '1')
    }
    await page.screenshot({ path: image })
    requireThat((await stat(image)).size > 0, '未取得浏览器验证截图')
    return { checks, image }
  } finally {
    signal?.removeEventListener('abort', abort)
    await browser.close()
  }
}
export async function verifyArtifact(home, input, config, signal, run = renderBrowser) {
  const { source, expected, type } = input
  requireThat(
    typeof source === 'string' &&
      source.length > 0 &&
      source.length <= 250000 &&
      typeof expected === 'string' &&
      expected.length <= 30000,
    '内容为空或文件超出大小限制',
  )
  const folder = join(home, 'verification', randomUUID())
  const file = await saveText(join(folder, 'artifact.txt'), source)
  const contents = await readFile(file, 'utf8')
  const result =
    type === 'file'
      ? { checks: [contents === expected] }
      : await run(
          await saveText(join(folder, 'verify.html'), pageFor(input)),
          folder,
          config.browserExecutable,
          signal,
          input,
        )
  const summary = {
    ...result,
    type,
    passed: result.checks.filter(Boolean).length,
    total: result.checks.length,
    hash: digest(contents),
    folder,
  }
  await save(join(folder, 'evidence.json'), summary)
  return summary
}
