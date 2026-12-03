import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-plugin-manager'
import type {} from '@deepseek-ai/dsh-token-meter/client'

/** Project the host's public bundle catalogue and per-session usage into the desktop's Apps and Usage pages. */
export function installNodExtensions(ctx: Context): void {
  const json = (value: unknown, status = 200) =>
    Response.json(value, { status, headers: { 'cache-control': 'no-store' } })

  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/workbench/plugins', methods: ['GET'], requestBody: 'buffered',
    async fetch() {
      const manager = ctx.get('pluginManager')
      if (!manager) return json({ message: 'Plugin management is unavailable in this host profile.' }, 503)
      const bundles = await manager.listBundles()
      return json(bundles.filter(bundle => bundle.listedByDefault !== false || bundle.enabled || bundle.installed)
        .map(bundle => ({
          name: bundle.name,
          title: bundle.meta?.title ?? bundle.name,
          description: bundle.meta?.description ?? bundle.description,
          version: bundle.version ?? bundle.installTarget?.version,
          available: bundle.availability !== 'missing',
          enabled: bundle.enabled,
          declared: bundle.installed,
          error: bundle.error?.code,
        })))
    },
  }))

  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/workbench/usage', methods: ['GET'], requestBody: 'buffered',
    async fetch(request) {
      const sessions = await ctx.sessionController.list({}, request.signal)
      return json(sessions.items.filter(row => !row.blank).map(row => ({
        id: row.sessionId, title: row.projections?.values.title || row.sessionId, updatedAt: row.updatedAt,
        usage: row.projections?.values.tokenUsage ?? null,
        cached: row.projections?.kind === 'cached',
      })))
    },
  }))
}
