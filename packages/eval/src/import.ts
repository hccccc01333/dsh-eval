/**
 * Cross-harness trace import: Codex and Claude Code session JSONL become the
 * eval trace vocabulary so report and compare can fold metrics over runs
 * recorded by other agents. Each importer synthesizes one turn (and one step)
 * per user message, preserving assistant text and tool calls/results; model
 * token usage is not part of either external format, so token metrics stay
 * zero.
 *
 * @module dsh-eval/import
 */

import { readFile } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { computeMetrics } from './metrics.ts'
import { parseSessionLog } from './trace.ts'
import type { EvalRun, EvalTrace } from './types.ts'

/** Synthetic event-time spacing keeps imported metrics deterministic. */
const STEP_MS = 1000
/** Epoch base for imported traces without a real timestamp. */
const BASE_MS = 1_700_000_000_000

/** A pending event row before seq/time assignment. */
interface ParsedEvent {
  type: string
  data: unknown
  /** V4 surface-bearing rows carry an explicit append/replacement marker. */
  surfaceOp?: 'append'
}

/** Join an external-log line's timestamp (ISO or epoch) with a synthetic offset. */
function eventTime(lineIndex: number): number {
  return BASE_MS + lineIndex * STEP_MS
}

/** Split external JSONL, tolerating a UTF-8 BOM before the first line. */
function splitLines(text: string): string[] {
  return text.replace(/^\uFEFF/u, '').split(/\r?\n/u)
}

/** Extract display text from a string, a single text block, or a block array. */
function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    return value.flatMap((block) => {
      if (typeof block !== 'object' || block === null) return []
      const text = (block as Record<string, unknown>).text
      return typeof text === 'string' ? [text] : []
    }).join('')
  }
  if (typeof value === 'object') {
    const text = (value as Record<string, unknown> | null)?.text
    return typeof text === 'string' ? text : ''
  }
  return ''
}

/** Stable synthetic session id from the source filename. */
function sessionIdFrom(source: string): string {
  const safe = basename(source).replace(/[^A-Za-z0-9._-]/gu, '-').replace(/^-+|-+$/gu, '')
  return safe === '' ? 'imported' : safe
}

/** Assemble parsed events into a validated trace with contiguous seqs. */
function assembleTrace(events: readonly ParsedEvent[], id: string): EvalTrace {
  const lines = [
    JSON.stringify({
      type: 'session',
      version: 4,
      id,
      createdAt: eventTime(0),
      isSeeded: false,
      delegationDepth: 0,
    }),
    ...events.map((event, index) => JSON.stringify({
      seq: index,
      time: eventTime(index + 1),
      type: event.type,
      data: event.data,
      ...(event.surfaceOp === undefined ? {} : { surfaceOp: event.surfaceOp }),
    })),
    '',
  ]
  return parseSessionLog(lines.join('\n'))
}

/** Synthesize one v4 assistant message row, optionally advertising tool calls. */
function assistantRow(turn: number, step: number, id: string, content: unknown[]): ParsedEvent {
  return {
    type: 'assistant/message',
    surfaceOp: 'append',
    data: {
      turn,
      step,
      message: {
        id,
        role: 'assistant',
        content,
        source: { kind: 'model', provider: 'imported', model: 'imported' },
      },
      stream: [],
    },
  }
}

/** Synthesize one v4 tool result row from an external log entry. */
function toolResultRow(
  turn: number,
  step: number,
  id: string,
  callId: string,
  output: string,
  isError: boolean,
): ParsedEvent {
  return {
    type: 'tool/result',
    surfaceOp: 'append',
    data: {
      turn,
      step,
      message: {
        id,
        role: 'tool',
        content: [{ type: 'text', text: output }],
        source: { kind: 'tool', callId },
        toolCallId: callId,
        isError,
      },
    },
  }
}

/** Close the current synthesized turn with step/end and turn/end. */
function closeTurn(
  events: ParsedEvent[],
  turn: number,
  step: number,
  open: boolean,
): boolean {
  if (!open) return false
  events.push({ type: 'step/end', data: { turn, step } })
  events.push({ type: 'turn/end', data: { turn, reason: { kind: 'completed' } } })
  return true
}

/**
 * Import a Codex session JSONL (lines of `response_item` records) as a trace.
 * @param text - the Codex log's UTF-8 text.
 * @param source - the source file path, used for the synthetic session id.
 * @returns the imported trace; non-`response_item` lines are skipped.
 */
export function importCodexLog(text: string, source: string): EvalTrace {
  const events: ParsedEvent[] = []
  let turn = 0
  let step = 0
  let open = false
  let callCounter = 0
  let resultCounter = 0
  let messageCounter = 0
  const advertised = new Set<string>()
  let lastAssistant: { turn: number; step: number; content: unknown[] } | null = null
  const close = (): void => {
    open = closeTurn(events, turn, step, open)
  }
  for (const line of splitLines(text)) {
    if (line.trim() === '') continue
    let record: unknown
    try {
      record = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof record !== 'object' || record === null) continue
    const row = record as Record<string, unknown>
    if (row.type !== 'response_item' || typeof row.payload !== 'object' || row.payload === null) continue
    const payload = row.payload as Record<string, unknown>
    if (payload.type === 'message' && payload.role === 'user') {
      close()
      turn += 1
      step = 1
      open = true
      messageCounter += 1
      events.push({ type: 'turn/start', data: { turn } })
      events.push({
        type: 'user/message',
        surfaceOp: 'append',
        data: {
          id: `user-${messageCounter}`,
          role: 'user',
          content: [{ type: 'text', text: textOf(payload.content) }],
          source: { kind: 'user' },
        },
      })
      events.push({ type: 'step/start', data: { turn, step } })
    } else if (payload.type === 'message' && payload.role === 'assistant') {
      messageCounter += 1
      const content: unknown[] = [
        { type: 'text', text: textOf(payload.content) },
      ]
      events.push(assistantRow(turn, step, `assistant-${messageCounter}`, content))
      lastAssistant = { turn, step, content }
    } else if (payload.type === 'function_call') {
      callCounter += 1
      const callId = typeof payload.call_id === 'string' ? payload.call_id : `codex-call-${callCounter}`
      const name = typeof payload.name === 'string' ? payload.name : 'tool'
      const argumentsText = typeof payload.arguments === 'string' ? payload.arguments : '{}'
      const block = { type: 'tool-call', id: callId, name, arguments: argumentsText }
      if (lastAssistant !== null && lastAssistant.turn === turn && lastAssistant.step === step) {
        lastAssistant.content.push(block)
      } else {
        const content = [block]
        events.push(assistantRow(turn, step, `assistant-tool-${callCounter}`, content))
        lastAssistant = { turn, step, content }
      }
      advertised.add(callId)
      events.push({ type: 'tool/call', data: { turn, step, callId, name, arguments: argumentsText } })
    } else if (payload.type === 'function_call_output') {
      // Fallback ids pair by occurrence order: a call and its output each
      // increment their own counter, so two missing call_id values both get N.
      resultCounter += 1
      const callId = typeof payload.call_id === 'string' ? payload.call_id : `codex-call-${resultCounter}`
      if (!advertised.has(callId)) {
        events.push(assistantRow(turn, step, `assistant-tool-${callId}`, [
          { type: 'tool-call', id: callId, name: 'tool', arguments: '{}' },
        ]))
        events.push({ type: 'tool/call', data: { turn, step, callId, name: 'tool', arguments: '{}' } })
        advertised.add(callId)
      }
      const output = textOf(payload.output ?? payload.content)
      events.push(toolResultRow(turn, step, `tool-result-${resultCounter}`, callId, output, payload.is_error === true))
    }
  }
  close()
  return assembleTrace(events, sessionIdFrom(source))
}

/** Whether a Claude Code user message carries only tool results (not a new turn). */
function isToolResultUser(content: unknown): boolean {
  if (!Array.isArray(content)) return false
  return content.every(block =>
    typeof block === 'object' && block !== null && (block as Record<string, unknown>).type === 'tool_result')
}

/**
 * Import a Claude Code session JSONL (lines of `user`/`assistant` records) as
 * a trace.
 * @param text - the Claude Code log's UTF-8 text.
 * @param source - the source file path, used for the synthetic session id.
 * @returns the imported trace; non-user/assistant lines are skipped.
 */
export function importClaudeLog(text: string, source: string): EvalTrace {
  const events: ParsedEvent[] = []
  let turn = 0
  let step = 0
  let open = false
  let messageCounter = 0
  let autoCall = 0
  const advertised = new Set<string>()
  const close = (): void => {
    open = closeTurn(events, turn, step, open)
  }
  for (const line of splitLines(text)) {
    if (line.trim() === '') continue
    let record: unknown
    try {
      record = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof record !== 'object' || record === null) continue
    const row = record as Record<string, unknown>
    if ((row.type !== 'user' && row.type !== 'assistant')
      || typeof row.message !== 'object' || row.message === null) continue
    const message = row.message as Record<string, unknown>
    const content = message.content
    if (row.type === 'user' && !isToolResultUser(content)) {
      close()
      turn += 1
      step = 1
      open = true
      messageCounter += 1
      events.push({ type: 'turn/start', data: { turn } })
      events.push({
        type: 'user/message',
        surfaceOp: 'append',
        data: {
          id: `user-${messageCounter}`,
          role: 'user',
          content: [{ type: 'text', text: textOf(content) }],
          source: { kind: 'user' },
        },
      })
      events.push({ type: 'step/start', data: { turn, step } })
      continue
    }
    if (row.type === 'assistant') {
      const messageBlocks: unknown[] = []
      const calls: Array<{ callId: string; name: string; argumentsText: string }> = []
      if (typeof content === 'string') {
        messageBlocks.push({ type: 'text', text: content })
      } else {
        for (const block of Array.isArray(content) ? content : []) {
          if (typeof block !== 'object' || block === null) continue
          const item = block as Record<string, unknown>
          if (item.type === 'text') {
            messageBlocks.push({ type: 'text', text: typeof item.text === 'string' ? item.text : '' })
          } else if (item.type === 'tool_use') {
            const callId = typeof item.id === 'string' ? item.id : `claude-call-${++autoCall}`
            const name = typeof item.name === 'string' ? item.name : 'tool'
            const argumentsText = JSON.stringify(item.input ?? {})
            messageBlocks.push({ type: 'tool-call', id: callId, name, arguments: argumentsText })
            calls.push({ callId, name, argumentsText })
          }
        }
      }
      if (messageBlocks.length > 0) {
        messageCounter += 1
        events.push(assistantRow(turn, step, `assistant-${messageCounter}`, messageBlocks))
      }
      for (const call of calls) {
        advertised.add(call.callId)
        events.push({
          type: 'tool/call',
          data: { turn, step, callId: call.callId, name: call.name, arguments: call.argumentsText },
        })
      }
      continue
    }
    // Reaching here means a tool-result user message: the plain-user branch
    // above already excluded non-tool-result content.
    const blocks = content as readonly Record<string, unknown>[]
    for (const item of blocks) {
      let callId = typeof item.tool_use_id === 'string' ? item.tool_use_id : ''
      if (callId === '') {
        const pending = [...advertised]
        callId = pending.length > 0 ? pending[pending.length - 1]! : `claude-call-${++autoCall}`
      }
      if (!advertised.has(callId)) {
        events.push(assistantRow(turn, step, `assistant-tool-${callId}`, [
          { type: 'tool-call', id: callId, name: 'tool', arguments: '{}' },
        ]))
        events.push({ type: 'tool/call', data: { turn, step, callId, name: 'tool', arguments: '{}' } })
        advertised.add(callId)
      }
      events.push(toolResultRow(turn, step, `tool-result-${messageCounter}`, callId, textOf(item.content), item.is_error === true))
    }
  }
  close()
  return assembleTrace(events, sessionIdFrom(source))
}

/** Import formats the CLI accepts. */
export type ImportFormat = 'codex' | 'claude-code'

/**
 * Load an external session log and build a one-trial run record from it.
 * @param format - the external harness format.
 * @param path - the session JSONL path.
 * @param caseId - the imported trial's case id.
 * @returns the run record with one completed trial.
 */
export async function importTraceFile(format: ImportFormat, path: string, caseId: string): Promise<EvalRun> {
  const absolute = resolve(path)
  const text = await readFile(absolute, 'utf8')
  const trace = format === 'codex'
    ? importCodexLog(text, absolute)
    : importClaudeLog(text, absolute)
  const metrics = computeMetrics(trace.events, undefined)
  return {
    benchmark: `import:${format}`,
    model: 'imported',
    createdAt: Date.now(),
    trials: 1,
    seed: 0,
    pricing: null,
    tempRoot: dirname(absolute),
    cases: [{
      caseId,
      trial: 1,
      status: 'completed',
      tracePath: absolute,
      exitCode: null,
      timedOut: false,
      metrics,
    }],
    aggregate: metrics,
    grading: null,
  }
}
