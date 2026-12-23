import { mkdirSync, mkdtempSync, rmSync, writeFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { errorText, findPrimarySessionLog, findSessionLogs, loadTrace, mergeTraces, parseSessionLog } from '../src/trace.ts'

const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-eval-trace-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

const FIXTURE = fileURLToPath(new URL('./fixtures/session.jsonl', import.meta.url))

const HEADER = '{"type":"session","version":4,"id":"session-t","createdAt":1,"isSeeded":false,"delegationDepth":0}'

describe('dsh-eval trace parsing', () => {
  it('parses the v4 fixture log into a trace with contiguous events', async () => {
    const trace = await loadTrace(FIXTURE)
    expect(String(trace.sessionId)).toBe('session-eval-fixture')
    expect(trace.createdAt).toBe(1700000000000)
    expect(trace.events).toHaveLength(8)
    expect(trace.events.map(event => event.type)).toEqual([
      'turn/start', 'user/message', 'step/start', 'assistant/message',
      'tool/call', 'tool/result', 'step/end', 'turn/end',
    ])
  })

  it('keeps the embedded v4 assistant stream records intact', () => {
    const stream = [
      { type: 'chunk', time: 10, chunk: { type: 'text-delta', index: 0, text: 'Hi' } },
      { type: 'chunk', time: 12, chunk: { type: 'text-delta', index: 0, text: '!' } },
    ]
    const log = [
      HEADER,
      '{"seq":0,"type":"turn/start","time":1,"data":{"turn":1}}',
      '{"seq":1,"type":"step/start","time":2,"data":{"turn":1,"step":1}}',
      '{"seq":2,"type":"assistant/message","time":3,"surfaceOp":"append","data":{"turn":1,"step":1,'
        + '"message":{"id":"a1","role":"assistant","content":[{"type":"text","text":"Hi!"}],'
        + '"source":{"kind":"model","provider":"deepseek","model":"m"}},'
        + `"stream":${JSON.stringify(stream)}}}`,
      '{"seq":3,"type":"step/end","time":4,"data":{"turn":1,"step":1}}',
      '{"seq":4,"type":"turn/end","time":5,"data":{"turn":1,"reason":{"kind":"completed"}}}',
    ].join('\n')
    const trace = parseSessionLog(`${log}\n`)
    expect(trace.events[2]?.type).toBe('assistant/message')
    expect((trace.events[2] as { data: { stream: unknown } }).data.stream).toEqual(stream)
  })

  it('rejects an empty log', () => {
    expect(() => parseSessionLog('')).toThrow('empty session log')
  })

  it('rejects a malformed header with a line-1 diagnostic', () => {
    expect(() => parseSessionLog('{"type":"nope"}\n')).toThrow('invalid header at line 1')
    expect(() => parseSessionLog('not json\n')).toThrow('invalid header at line 1')
  })

  it('parses a log whose first line carries a UTF-8 BOM', () => {
    const trace = parseSessionLog(`\uFEFF${HEADER}\n`)
    expect(String(trace.sessionId)).toBe('session-t')
  })

  it('rejects an unparsable event row', () => {
    expect(() => parseSessionLog(`${HEADER}\nnot json\n`)).toThrow('invalid JSON at line 2')
  })

  it('rejects a seq gap', () => {
    const row = '{"seq":5,"type":"step/end","time":2,"data":{"turn":0,"step":0}}'
    expect(() => parseSessionLog(`${HEADER}\n${row}\n`)).toThrow('seq gap (expected 0, got 5)')
  })

  it('reports a relationship error raised when the restore finishes', () => {
    const log = [
      HEADER,
      '{"seq":0,"type":"turn/start","time":1,"data":{"turn":1}}',
      '{"seq":1,"type":"step/end","time":2,"data":{"turn":1,"step":1}}',
      '',
    ].join('\n')
    expect(() => parseSessionLog(log)).toThrow('corrupt session log: step/end does not match an open turn and step')
  })

  it('renders both Error and non-Error thrown values as one-line messages', () => {
    expect(errorText(new Error('boom'))).toBe('boom')
    expect(errorText('plain failure')).toBe('plain failure')
  })
})

describe('dsh-eval primary-log discovery', () => {
  it('returns null for a missing or empty root', async () => {
    expect(await findPrimarySessionLog(join(tempDir(), 'absent'))).toBeNull()
    expect(await findPrimarySessionLog(tempDir())).toBeNull()
  })

  it('finds the newest primary log in a nested tree', async () => {
    const root = tempDir()
    const newestDir = join(root, 'a')
    const olderDir = join(root, 'b')
    const emptyDir = join(root, 'c')
    mkdirSync(newestDir, { recursive: true })
    mkdirSync(olderDir, { recursive: true })
    mkdirSync(emptyDir, { recursive: true })
    writeFileSync(join(root, 'stray.txt'), 'not a log')
    const newest = join(newestDir, 'session.jsonl')
    const older = join(olderDir, 'session.jsonl')
    writeFileSync(newest, `${HEADER}\n`)
    writeFileSync(older, `${HEADER}\n`)
    // Alphabetical iteration visits a (newest) before b (older), exercising the
    // keep-existing branch; c has no log and stray.txt is not a primary log.
    utimesSync(newest, new Date(3000), new Date(3000))
    utimesSync(older, new Date(1000), new Date(1000))
    expect(await findPrimarySessionLog(root)).toBe(newest)
  })

  it('keeps the newer nested log over an older top-level log', async () => {
    const root = tempDir()
    const nestedDir = join(root, 'a')
    mkdirSync(nestedDir, { recursive: true })
    const nested = join(nestedDir, 'session.jsonl')
    const top = join(root, 'session.jsonl')
    writeFileSync(nested, `${HEADER}\n`)
    writeFileSync(top, `${HEADER}\n`)
    // readdir visits the nested directory before the top-level file, so the
    // file comparison must keep the newer nested log.
    utimesSync(nested, new Date(3000), new Date(3000))
    utimesSync(top, new Date(1000), new Date(1000))
    expect(await findPrimarySessionLog(root)).toBe(nested)
  })
})

describe('dsh-eval session-log merging', () => {
  it('finds every session log in ascending mtime order', async () => {
    expect(await findSessionLogs(join(tempDir(), 'absent'))).toEqual([])
    const root = tempDir()
    const firstDir = join(root, 'a')
    const secondDir = join(root, 'b')
    mkdirSync(firstDir, { recursive: true })
    mkdirSync(secondDir, { recursive: true })
    const first = join(firstDir, 'session.jsonl')
    const second = join(secondDir, 'session.jsonl')
    writeFileSync(first, `${HEADER}\n`)
    writeFileSync(second, `${HEADER}\n`)
    writeFileSync(join(root, 'stray.txt'), 'not a log')
    utimesSync(first, new Date(1000), new Date(1000))
    utimesSync(second, new Date(3000), new Date(3000))
    expect(await findSessionLogs(root)).toEqual([first, second])
  })

  it('finds a flat top-level log', async () => {
    const root = tempDir()
    const top = join(root, 'session.jsonl')
    writeFileSync(top, `${HEADER}\n`)
    expect(await findSessionLogs(root)).toEqual([top])
  })

  it('merges traces into one timeline sorted by event time', () => {
    const primary = parseSessionLog(
      `${HEADER}\n{"seq":0,"type":"turn/start","time":10,"data":{"turn":1}}\n`,
    )
    const child = parseSessionLog(
      '{"type":"session","version":4,"id":"child","createdAt":5,"isSeeded":false,"delegationDepth":1}\n'
      + '{"seq":0,"type":"turn/start","time":20,"data":{"turn":1}}\n',
    )
    const merged = mergeTraces([primary, child])
    expect(String(merged.sessionId)).toBe('session-t')
    expect(merged.createdAt).toBe(1)
    expect(merged.events.map(event => event.time)).toEqual([10, 20])
  })

  it('breaks event-time ties by source order', () => {
    const primary = parseSessionLog(
      `${HEADER}\n{"seq":0,"type":"turn/start","time":10,"data":{"turn":1}}\n`,
    )
    const child = parseSessionLog(
      '{"type":"session","version":4,"id":"child","createdAt":5,"isSeeded":false,"delegationDepth":1}\n'
      + '{"seq":0,"type":"turn/start","time":10,"data":{"turn":1}}\n',
    )
    const merged = mergeTraces([primary, child])
    expect(merged.events[0]).toBe(primary.events[0])
    expect(merged.events[1]).toBe(child.events[0])
  })

  it('rejects merging zero traces', () => {
    expect(() => mergeTraces([])).toThrow('requires at least one trace')
  })
})
