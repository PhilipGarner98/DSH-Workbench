import type { Context } from '@deepseek-ai/cordis'
import { expect, it, vi } from 'vitest'
import { installNodExtensions } from '../src/nod/extensions.ts'

function install(pluginManager?: object, items: object[] = []) {
  const handlers = new Map<string, (request: Request) => Promise<Response>>()
  const ctx = {
    effect: (setup: () => void) => setup(),
    connection: {
      fetch: { register: (route: { path: string; methods: string[]; fetch: (request: Request) => Promise<Response> }) => {
        expect(route.methods).toEqual(['GET'])
        handlers.set(route.path, route.fetch)
      } },
    },
    get: (name: string) => name === 'pluginManager' ? pluginManager : undefined,
    sessionController: { list: vi.fn().mockResolvedValue({ items }) },
  }
  installNodExtensions(ctx as unknown as Context)
  return (name: string) => handlers.get('/api/workbench/' + name)!(new Request('http://localhost/api/workbench/' + name))
}

it('shows the public bundle catalog and excludes machine-specific and private installation information', async () => {
  const bundles = [
    { name: 'calendar', meta: { title: { en: 'Calendar' } }, availability: 'profile', enabled: true, installed: true, source: '/private/location' },
    { name: 'mail', installTarget: { version: '2.0.0', spec: '/other/private/location' }, availability: 'missing', enabled: false, installed: false },
    { name: 'hidden', listedByDefault: false, enabled: false, installed: false },
  ]
  const response = await install({ listBundles: async () => bundles })('plugins')
  expect(await response.json()).toEqual([
    { name: 'calendar', title: { en: 'Calendar' }, enabled: true, available: true, declared: true },
    { name: 'mail', title: 'mail', version: '2.0.0', enabled: false, available: false, declared: false },
  ])
  expect((await install()('plugins')).status).toBe(503)
})

it('reports individual native session measurements and preserves the difference between absent and zero usage', async () => {
  const usage = { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }
  const sessions = [
    { blank: true, sessionId: 'draft' },
    { sessionId: 'root', updatedAt: 45, projections: { kind: 'cached', values: { title: 'Assistant', tokenUsage: usage } } },
    { sessionId: 'fork', parentSessionId: 'root', updatedAt: 34 },
  ]
  const response = await install(undefined, sessions)('usage')
  expect(await response.json()).toEqual([
    { id: 'root', updatedAt: 45, title: 'Assistant', usage, cached: true },
    { id: 'fork', updatedAt: 34, title: 'fork', usage: null, cached: false },
  ])
})
