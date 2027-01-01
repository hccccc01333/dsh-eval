import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir, readdir, stat } from 'node:fs/promises'
import { dirname, resolve, join } from 'node:path'
import { homedir } from 'node:os'

export function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}
export const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const json = (value) => JSON.stringify(value, null, 2) + '\n'

export function redact(text) {
  return String(text)
    .replace(
      /-----BEGIN [^-\r\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\r\n]*PRIVATE KEY-----|$)/gi,
      '[PRIVATE KEY]',
    )
    .replace(/\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]{8,}/gi, '[KEY]')
    .replace(/(bearer\s+)[^\s"'，。]+/gi, '$1[KEY]')
    .replace(
      /((?:api[-_ ]?key|access[-_ ]?token|token|password|passwd|secret|密码|密钥)["']?\s*[:=：]\s*)("[^"\n]*"|'[^'\n]*'|[^\s,;，。]+)/gi,
      '$1[SECRET]',
    )
    .replace(/[A-Za-z]:[\\/]Users[\\/][^\\/ \n]+|\/(?:Users|home)\/[^/ \n]+/gi, '[HOME]')
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[EMAIL]')
    .replace(/\b1[3-9]\d{9}\b/g, '[PHONE]')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
}

export async function readText(file) {
  const info = await stat(file)
  requireThat(info.isFile() && info.size <= 64 * 1024 * 1024, '请选择 64 MiB 以内的普通文件')
  return (await readFile(file, 'utf8')).replace(/^\uFEFF/, '')
}
export async function readJson(file) {
  const text = await readText(file)
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('JSON 格式有误，请检查文件')
  }
}
export async function save(file, data) {
  return saveText(file, json(data))
}
export async function saveText(file, text) {
  await mkdir(dirname(resolve(file)), { recursive: true, mode: 0o700 })
  try {
    await writeFile(file, text, { flag: 'wx', mode: 0o600 })
  } catch (e) {
    if (e.code === 'EEXIST') throw new Error('记录已经存在，请换一个新名称。原文件未覆盖。')
    throw e
  }
  return resolve(file)
}
export const dshHome = () => process.env.DSH_HOME || join(homedir(), '.dsh')
export const defaultHome = () => process.env.DSH_REGRESSION_HOME || join(dshHome(), 'regression')
const extension = (domain) => (domain === 'dashboards' ? '.html' : '.json')
export function recordPath(root, domain, label) {
  requireThat(
    /^[a-zA-Z0-9][\w-]{0,47}$/.test(label || '') && !/^(con|prn|nul|aux|com\d|lpt\d)$/i.test(label),
    '名称只用英文字母、数字、下划线和短横线，最长 48 字符',
  )
  return join(root, domain, label + extension(domain))
}
export async function labels(root, domain) {
  try {
    const suffix = extension(domain)
    return (await readdir(join(root, domain)))
      .filter((x) => x.endsWith(suffix))
      .map((x) => x.slice(0, -suffix.length))
      .sort()
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
}
