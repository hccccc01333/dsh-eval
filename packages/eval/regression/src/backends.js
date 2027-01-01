import { requireThat } from './common.js'

// Normalize DSH's streamed blocks. Keep provider replay metadata only in memory.
export function dshBackend(llm, provider, model) {
  requireThat(llm?.stream && provider && model, '请指定 provider/model，或先在这条会话里使用一次模型')
  return {
    mode: 'dsh',
    provider,
    model,
    async infer(req) {
      const messages = req.messages.map((m, i) => {
        const base = {
          id: 'reg-' + i,
          role: m.role,
          content: m.content ? [{ type: 'text', text: m.content }] : [],
        }
        if (m.role === 'tool')
          return { ...base, toolCallId: m.id, isError: m.error, source: { kind: 'tool', callId: m.id } }
        if (m.role === 'user') return { ...base, source: { kind: 'user' } }
        return {
          ...base,
          content: m.blocks || [
            ...(m.reasoning ? [{ type: 'reasoning', text: m.reasoning }] : []),
            ...base.content,
            ...m.calls.map((c) => ({ type: 'tool-call', ...c })),
          ],
          source: {
            kind: 'model',
            provider,
            model,
            ...(m.replayState ? { replayState: m.replayState } : {}),
          },
        }
      })
      const { collectResponse } = await import('../../shared/stream.js')
      const { blocks, usage, finish, replayState, text } = await collectResponse(
        llm.stream({
          provider,
          model,
          messages,
          system: req.system,
          tools: req.tools,
          maxTokens: req.maxTokens,
          signal: req.signal,
        }),
      )
      requireThat(
        finish === 'stop' || finish === 'tool-calls',
        'DSH 未完成响应（' + (finish ?? '流提前结束') + '）',
      )
      const calls = blocks
        .filter((b) => b.type === 'tool-call')
        .map(({ id, name, arguments: args }) => ({ id, name, arguments: args }))
      requireThat(finish !== 'tool-calls' || calls.length, '缺少工具调用数据')
      return {
        text,
        calls,
        blocks,
        replayState,
        tokens: usage ? usage.inputTokens + usage.outputTokens : null,
      }
    },
  }
}

// Standalone CLI mode. Nothing in a suite can select the network destination.
export function apiBackend(model, env = process.env) {
  requireThat(
    model && env.REGRESSION_API_URL,
    '请设置 REGRESSION_API_URL 为完整的 Chat Completions 地址，并指定模型',
  )
  const url = new URL(env.REGRESSION_API_URL)
  requireThat(
    !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))),
    '仅接受 HTTPS 或本机 HTTP 地址，不允许 URL 凭据及查询参数',
  )
  return {
    mode: 'api',
    provider: url.origin,
    model,
    async infer(req) {
      const messages = [
        { role: 'system', content: req.system },
        ...req.messages.map((m) => {
          if (m.role === 'tool') return { role: 'tool', content: m.content, tool_call_id: m.id }
          if (m.role === 'user') return m
          return {
            role: 'assistant',
            content: m.content,
            tool_calls: m.calls.map((c) => ({
              id: c.id,
              type: 'function',
              function: { name: c.name, arguments: c.arguments },
            })),
            ...(m.reasoning ? { reasoning_content: m.reasoning } : {}),
          }
        }),
      ]
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        signal: req.signal,
        headers: {
          'content-type': 'application/json',
          ...(env.REGRESSION_API_KEY ? { authorization: 'Bearer ' + env.REGRESSION_API_KEY } : {}),
        },
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          max_tokens: req.maxTokens,
          tools: req.tools.map((t) => ({ type: 'function', function: t })),
        }),
      })
      requireThat(response.ok, '模型服务返回 HTTP ' + response.status)
      const data = await response.json()
      const item = data.choices?.[0]
      requireThat(['stop', 'tool_calls'].includes(item?.finish_reason), '响应不完整或未正常结束')
      const calls = (item.message.tool_calls ?? []).map((c) => ({
        id: c.id,
        name: c.function.name,
        arguments: c.function.arguments,
      }))
      requireThat(item.finish_reason !== 'tool_calls' || calls.length, '响应缺少工具调用')
      return {
        text: item.message.content ?? '',
        reasoning: item.message.reasoning_content,
        calls,
        tokens: data.usage?.total_tokens,
      }
    },
  }
}

export function fixtureBackend(label, script) {
  return {
    mode: 'fixture',
    provider: 'local-demo',
    model: label,
    async infer({ caseId, step }) {
      const entry = script[caseId]?.[step]
      requireThat(entry, '缺少模拟响应 ' + caseId)
      return {
        text: entry.text ?? '',
        calls: (entry.calls ?? []).map((c, i) => ({
          name: c.name,
          id: 'f-' + step + '-' + i,
          arguments: JSON.stringify(c.args),
        })),
      }
    },
  }
}
