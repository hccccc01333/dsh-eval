import type { BlockAssembler, LlmRuntime } from '@deepseek-ai/dsh-llm'

export function collectResponse(chunks: ReturnType<LlmRuntime['stream']>): Promise<{
  text: string
  blocks: ReturnType<BlockAssembler['blocks']>
  finish: string | undefined
  usage: BlockAssembler['usage']
  replayState: BlockAssembler['replayState']
}>
