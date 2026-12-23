/**
 * Session-log harvesting and parsing for dsh-eval. A trial's headless dsh
 * writes a plain-JSONL session log under its DSH_HOME; the importer reads the
 * header line, decodes every event row through the session format catalog
 * (migrating historical generations to the current one), and enforces seq
 * continuity.
 *
 * @module dsh-eval/trace
 */

import { createHash } from 'node:crypto'
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { SessionId, type SessionEvent } from '@deepseek-ai/dsh-session'
import { createSessionFormatCatalogWithChildren } from '@deepseek-ai/dsh-session-format-catalog'
import { z } from 'zod'
import type { EvalTrace } from './types.ts'

const headerSchema = z.object({
  type: z.literal('session'),
  id: z.string().min(1),
  createdAt: z.number().nonnegative(),
}).loose()

/**
 * Render an unknown thrown value as a one-line message.
 * @param error - the thrown value.
 * @returns the message text.
 */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Format catalog used to decode session logs. The V3→V4 migration needs
 * explicit child evidence; eval's harvested logs are parent logs whose child
 * logs are merged separately, so the parent declares no children.
 */
const formatCatalog = createSessionFormatCatalogWithChildren([])

/**
 * Parse a plain-JSONL session log into a trace.
 * @param text - the log file's UTF-8 text, header line first.
 * @returns the parsed trace.
 * @throws when the header is missing or malformed, a row is not valid JSON,
 *   or event seqs are not contiguous.
 */
export function parseSessionLog(text: string): EvalTrace {
  // A leading UTF-8 BOM would otherwise make line 1's header unparseable.
  const normalized = text.replace(/^\uFEFF/u, '')
  const lines = normalized.split(/\r?\n/u).filter(line => line.trim() !== '')
  if (lines.length === 0) throw new Error('empty session log')
  let rawHeader: unknown
  try {
    rawHeader = JSON.parse(lines[0] as string)
    headerSchema.parse(rawHeader)
  } catch {
    throw new Error('corrupt session log: invalid header at line 1')
  }
  let restore: ReturnType<typeof formatCatalog.createRestore>
  try {
    restore = formatCatalog.createRestore(rawHeader, { recovery: 'strict', validation: 'current' })
  } catch (error) {
    throw new Error(`corrupt session log: invalid header at line 1: ${errorText(error)}`)
  }
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index] as string
    let record: unknown
    try {
      record = JSON.parse(line)
    } catch {
      throw new Error(`corrupt session log: invalid JSON at line ${index + 1}`)
    }
    try {
      restore.decodeRow(record)
    } catch (error) {
      throw new Error(`corrupt session log: invalid event at line ${index + 1}: ${errorText(error)}`)
    }
  }
  let artifact: ReturnType<typeof restore.finish>
  try {
    artifact = restore.finish()
  } catch (error) {
    throw new Error(`corrupt session log: ${errorText(error)}`)
  }
  // The format catalog's restore already refuses non-contiguous seqs, so the
  // restored artifact is the contiguous event list.
  const events = artifact.events as unknown as SessionEvent[]
  const meta = artifact.header as Readonly<Record<string, unknown>>
  return {
    sessionId: SessionId(String(meta.id)),
    createdAt: Number(meta.createdAt),
    events,
  }
}

/**
 * Load and parse the primary session log at a path.
 * @param path - absolute path to a `session.v<N>.jsonl` (or legacy
 *   `session.jsonl`) file.
 * @returns the parsed trace.
 */
export async function loadTrace(path: string): Promise<EvalTrace> {
  return parseSessionLog(await readFile(path, 'utf8'))
}

/**
 * Match one canonical session log basename: the legacy `session.jsonl` or a
 * generation-named `session.v<N>.jsonl` (compressed `.jsonl.zstd` logs are not
 * harvested; the eval overlay forces `compression: none`).
 */
const SESSION_LOG_FILENAME = /^session(?:\.v\d+)?\.jsonl$/u

/**
 * Find the newest primary session log under a DSH_HOME tree, descending into
 * directories without following symlinks.
 * @param root - the DSH_HOME directory to scan.
 * @returns the newest primary log's absolute path, or null when none exists.
 */
export async function findPrimarySessionLog(root: string): Promise<string | null> {
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return null
  }
  let best: { path: string; mtime: number } | null = null
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const found = await findPrimarySessionLog(join(root, entry.name))
      if (found !== null) {
        const mtime = (await stat(found)).mtimeMs
        if (best === null || mtime > best.mtime) best = { path: found, mtime }
      }
    } else if (entry.isFile() && SESSION_LOG_FILENAME.test(entry.name)) {
      const mtime = (await stat(join(root, entry.name))).mtimeMs
      if (best === null || mtime > best.mtime) best = { path: join(root, entry.name), mtime }
    }
  }
  return best?.path ?? null
}

/**
 * Find every canonical session log under a DSH_HOME tree, sorted by modification
 * time ascending so the parent session (started first) comes first.
 * @param root - the DSH_HOME directory to scan.
 * @returns absolute log paths in ascending mtime order.
 */
export async function findSessionLogs(root: string): Promise<string[]> {
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return []
  }
  const found: { path: string; mtime: number }[] = []
  for (const entry of entries) {
    if (entry.isDirectory()) {
      for (const nested of await findSessionLogs(join(root, entry.name))) {
        found.push({ path: nested, mtime: (await stat(nested)).mtimeMs })
      }
    } else if (entry.isFile() && SESSION_LOG_FILENAME.test(entry.name)) {
      found.push({ path: join(root, entry.name), mtime: (await stat(join(root, entry.name))).mtimeMs })
    }
  }
  return found.sort((a, b) => a.mtime - b.mtime).map(entry => entry.path)
}

/**
 * Merge traces into one timeline: events from every trace sorted by event
 * time, ties broken by source order. The primary trace's header (session id
 * and creation time) labels the merged trace.
 * @param traces - harvested traces, primary first.
 * @returns the merged trace.
 */
export function mergeTraces(traces: readonly EvalTrace[]): EvalTrace {
  const primary = traces[0]
  if (primary === undefined) throw new Error('mergeTraces requires at least one trace')
  const events = traces
    .flatMap((trace, source) => trace.events.map(event => ({ event, source })))
    .sort((a, b) => a.event.time - b.event.time || a.source - b.source)
    .map(entry => entry.event)
  return { sessionId: primary.sessionId, createdAt: primary.createdAt, events }
}

/**
 * Stable SHA-256 digest of a merged trace, used to prove that an offline
 * re-judge reads the same evidence the original run harvested.
 * @param trace - the merged trace.
 * @returns a lowercase hex digest.
 */
export function traceDigest(trace: EvalTrace): string {
  return createHash('sha256').update(JSON.stringify(trace)).digest('hex')
}
