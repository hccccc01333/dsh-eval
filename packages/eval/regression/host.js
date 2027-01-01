import * as regression from './index.js'

// Web and Desktop own their launcher arguments (including --help) and shutdown.
// profileContext is published before the launcher loads any bundle. Checking its
// layers also works for renamed profiles and does not depend on row order.
export function mountChat(ctx, config = {}) {
  const profile = ctx.get('profileContext')
  const interactive = profile?.startedBundles?.some((name) =>
    ['@deepseek-ai/dsh-web-app', '@deepseek-ai/dsh-desktop-host'].includes(name),
  )
  const mode = config.mode ?? (interactive || ['web', 'desktop'].includes(profile?.name) ? 'chat' : 'cli')
  if (mode === 'cli') return false
  if (mode !== 'chat') throw new Error('eval: mode must be chat or cli')
  // A profile mid-upgrade can still contain 0.1. Let the existing owner serve
  // that profile until the user disables it, without aborting the entire host.
  if (profile?.startedBundles?.includes('dsh-regression')) return true
  // Cordis owns this child and waits for commands and llm if they mount later.
  ctx.plugin(regression, config)
  return true
}
