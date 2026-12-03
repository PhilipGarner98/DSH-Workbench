/** Native and remote desktop Assistant panel, backed by the connected Host. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { ASSISTANT_CHANNEL, assistantId } from '../protocol.ts'
import { AssistantIcon, AssistantPage, type Actions } from './AssistantPage.tsx'
import { en, sv, zh, type AssistantKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    assistantHome: AssistantKey
  }
}

const PANEL = 'assistant-home' as MainPanelId
export const inject = ['connection', 'layout', 'locale', 'sessions', 'slots', 'uiWorkspace', 'remoteAccess']

/** Install the panel while the connected peer has full owner access.
 * @param ctx - connected client and UI services.
 */
export function apply(ctx: Context): void {
  const search = new URLSearchParams(globalThis.location?.search)
  const packageName = search.get('plugins')
  if (search.get('harness') === '1' && packageName !== null) {
    let opened = false
    ctx.inject(['pluginNavigation'], (scope) => {
      if (opened) return
      opened = true
      if (packageName) scope.pluginNavigation.openBundle(packageName)
      else scope.pluginNavigation.openList()
    })
  }
  for (const [locale, dictionary] of Object.entries({ en, sv, zh })) {
    ctx.effect(() => ctx.locale.register('assistantHome', locale, dictionary))
  }
  const connection = ctx.get('connection') as ConnectionHandle
  const t = ctx.locale.bind('assistantHome')
  const life = new AbortController()
  ctx.effect(() => () => { life.abort() })
  const navigate = (id: SessionId, selection: AbortSignal) => {
    if (!life.signal.aborted && !selection.aborted) ctx.uiWorkspace.openSession(id)
  }
  const actions: Actions = {
    async openPrimary(workspace, restore) {
      const selection = ctx.layout.beginNavigation()
      const id = SessionId(assistantId(workspace))
      if (restore) await ctx.uiWorkspace.unarchiveSession(id)
      const result = await connection.rpc.call(ASSISTANT_CHANNEL, 'open', workspace, life.signal)
      if (!result.ok) throw new Error(result.error.message)
      if (result.value !== id) throw new Error('Unexpected assistant session returned by the Host.')
      await ctx.sessions.refresh()
      navigate(id, selection)
    },
    async newTask(workspace) {
      const selection = ctx.layout.beginNavigation()
      const id = await ctx.sessions.create({ workspaceId: workspace })
      navigate(id, selection)
    },
    openSession(target) { ctx.uiWorkspace.openSession(target) },
    loadDelegates(sessionId) { return ctx.sessions.refreshProjections(sessionId) },
  }
  ctx.remoteAccess.whenAccess('workspace/create', function* () {
    yield ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main', key: PANEL, locale: 'assistantHome', inject: () => actions,
    }, AssistantPage))
    yield ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist', id: PANEL, order: -10, locale: 'assistantHome', label: () => t('panel'),
    }, AssistantIcon))
  })
}
