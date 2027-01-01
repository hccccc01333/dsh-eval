import type { Context } from '@deepseek-ai/cordis'

export function mountChat(ctx: Context, config?: { mode?: 'chat' | 'cli'; stateDir?: string }): boolean
