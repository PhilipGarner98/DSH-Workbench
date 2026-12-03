/** Adapt Nod routes to exact-match Harness Host endpoints. Each window has its own selected workspace. */
export function workspaceSelection(): string {
  return new URLSearchParams(location.search).get('workspace') ?? sessionStorage.getItem('nod.workspace') ?? ''
}

export function selectWorkspace(id: string) {
  sessionStorage.setItem('nod.workspace', id)
  const url = new URL('/', location.href)
  url.searchParams.set('workspace', id)
  location.assign(url.href)
}

export function setResolvedWorkspace(id: string) {
  sessionStorage.setItem('nod.workspace', id)
}

export function harnessRequest(path: string, method = 'GET'): { path: string; method: string } {
  const url = new URL(path, location.href)
  const workspace = workspaceSelection()
  if (workspace) url.searchParams.set('workspace', workspace)
  const thread = new URLSearchParams(location.search).get('threadId')
  if (thread && /^\/api\/(state|events|thread\/stop|messages(?:\/(?:around(?:\/.*)?|search))?)$/.test(url.pathname))
    url.searchParams.set('threadId', thread)

  const task = /^\/api\/tasks\/([^/]+)(?:\/(stop|commands))?$/.exec(url.pathname)
  const schedule = /^\/api\/schedules\/([^/]+)(?:\/(preview|run))?$/.exec(url.pathname)
  const around = /^\/api\/messages\/around\/([^/]+)$/.exec(url.pathname)
  const entity = task ?? schedule ?? around
  if (entity?.[1]) url.searchParams.set('id', decodeURIComponent(entity[1]))
  if (task) url.pathname = '/api/task' + (method === 'PATCH' ? '/rename' : task[2] ? '/' + task[2] : '')
  if (schedule) url.pathname = '/api/schedule' + (method === 'PATCH' ? '/update' : method === 'DELETE' ? '/delete' : schedule[2] ? '/' + schedule[2] : '')
  if (around) url.pathname = '/api/messages/around'
  if ((task || schedule || url.pathname === '/api/models/selection' || url.pathname === '/api/account') && ['PATCH','PUT','DELETE'].includes(method)) method = 'POST'
  return { path: url.pathname + url.search, method }
}
