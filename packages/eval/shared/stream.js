import { BlockAssembler } from '@deepseek-ai/dsh-llm'

// Keep one DSH chunk assembly path for judges and virtual tool trials.
// A stream ending without a finish chunk is distinguishable from an actual stop.
export async function collectResponse(chunks) {
  const assembler = new BlockAssembler()
  let finish
  for await (const chunk of chunks) {
    assembler.push(chunk)
    if (chunk.type === 'finish') finish = chunk.reason?.kind
  }
  const blocks = assembler.blocks()
  return {
    blocks,
    finish,
    usage: assembler.usage,
    replayState: assembler.replayState,
    text: blocks.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join(''),
  }
}
