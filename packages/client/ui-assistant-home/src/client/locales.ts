/** UI strings for the Assistant panel and its session statuses. */
export const en = {
  panel: 'Assistant', primary: 'Open assistant', restore: 'Restore assistant', newTask: 'New task',
  noWorkspaces: 'Add a workspace in the sidebar to start your assistant.', noTasks: 'No task sessions yet.',
  loading: 'Loading workspaces…', failed: 'The workspace list could not be loaded.',
  running: 'Running', waiting: 'Needs your reply', unread: 'New result', error: 'Failed', idle: 'Idle',
  taskSessions: 'Task sessions', delegated: 'Delegated work', loadingDelegates: 'Loading delegated work…', noDelegates: 'No delegated work yet.', delegateError: 'The delegated work could not be loaded.', external: 'External',
}
export type AssistantKey = keyof typeof en
export const zh: Record<AssistantKey, string> = {
  panel: '助手', primary: '打开助手', restore: '恢复助手', newTask: '新建任务',
  noWorkspaces: '在侧边栏添加工作区以启动助手。', noTasks: '暂无任务会话。',
  loading: '正在加载工作区…', failed: '无法加载工作区列表。',
  running: '运行中', waiting: '等待回复', unread: '新结果', error: '失败', idle: '空闲',
  taskSessions: '任务会话', delegated: '委派的工作', loadingDelegates: '正在加载委派的工作…', noDelegates: '暂无委派的工作。', delegateError: '无法加载委派的工作。', external: '外部',
}
export const sv: Record<AssistantKey, string> = {
  panel: 'Assistent', primary: 'Öppna assistenten', restore: 'Återställ assistenten', newTask: 'Ny uppgift',
  noWorkspaces: 'Lägg till en arbetsyta i sidomenyn för att starta assistenten.', noTasks: 'Inga uppgiftssessioner ännu.',
  loading: 'Hämtar arbetsytor…', failed: 'Det gick inte att hämta arbetsytorna.',
  running: 'Arbetar', waiting: 'Väntar på ditt svar', unread: 'Nytt resultat', error: 'Misslyckades', idle: 'Inaktiv',
  taskSessions: 'Uppgiftssessioner', delegated: 'Delegerade uppgifter', loadingDelegates: 'Hämtar delegerade uppgifter…', noDelegates: 'Inga delegerade uppgifter ännu.', delegateError: 'Kunde inte hämta delegerade uppgifter.', external: 'Extern',
}
