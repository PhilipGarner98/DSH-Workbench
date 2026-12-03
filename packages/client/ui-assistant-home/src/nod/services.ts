/** Authenticated Nod renderer bootstrap over the current Harness profile. */
import type { Context } from '@deepseek-ai/cordis'
import { getOrCreateAnonymousUserId } from '@deepseek-ai/dsh-anonymous-user-id'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-settings'
import { installNodAttachments } from './attachments.ts'
import { installNodExtensions } from './extensions.ts'
import { installNodSchedules } from './schedules.ts'

function isTheme(value: unknown): value is 'light' | 'dark' | 'system' {
  return value === 'light' || value === 'dark' || value === 'system'
}

function account(ctx: Context) {
  const section = ctx.get('settings')?.describe({ redactSecrets: true }).find(row => row.ns === 'ui-theme')?.value
  const preference = section && typeof section === 'object' && 'preference' in section ? section.preference : undefined
  return {
    user: { id: getOrCreateAnonymousUserId(), name: 'Workbench', email: null, avatarUrl: null },
    settings: { theme: isTheme(preference) ? preference : 'system', onboardingCompleted: true,
      usageData: false, traces: false, teamBotsNotified: false, teamBotsDismissed: true },
    capabilities: { developer: false, traces: false, turnTraces: false, updatesEmail: false },
  }
}

/** Mount only renderer capabilities supported by this Host. */
export function installNodServices(ctx: Context): void {
  const json = (value: unknown, status = 200) =>
    Response.json(value, { status, headers: { 'cache-control': 'no-store' } })
  const read = (path: string, value: () => unknown) => ctx.connection.fetch.register({
    path, methods: ['GET'], requestBody: 'buffered', fetch: async () => json(value()),
  })
  read('/api/session', () => account(ctx))
  read('/api/preferences', () => ({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, locale: null, hourCycle: 'auto' }))
  read('/api/speech', () => ({ transcription: false }))
  // Nod's chat uses this field to determine whether its own spending-limit feature paused the composer.
  read('/api/trust', () => ({ limit: null }))
  ctx.connection.fetch.register({
    path: '/api/account', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      const body: unknown = await request.json().catch(() => undefined)
      if (!body || typeof body !== 'object' || Object.keys(body).length !== 1 || !('theme' in body) || !isTheme(body.theme))
        return json({ error: 'Choose a light, dark or system theme.' }, 400)
      const settings = ctx.get('settings')
      if (!settings) return json({ error: 'Appearance settings are unavailable on this host.' }, 503)
      await settings.update('ui-theme', { preference: body.theme })
      return json(account(ctx))
    },
  })
  installNodAttachments(ctx)
  installNodSchedules(ctx)
  installNodExtensions(ctx)
}
