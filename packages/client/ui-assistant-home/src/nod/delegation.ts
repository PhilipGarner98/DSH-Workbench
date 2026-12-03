/** Stable routing guidance for the NOD primary assistant, attached to Harness prompt assembly. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-tools'
import { assistantId } from '../protocol.ts'

const routing = 'You maintain this workspace’s main NOD conversation. Answer short questions and follow-ups here. '
  + 'When the user gives you a substantial, self-contained assignment that can progress independently, '
  + 'delegate it with an available Harness subagent tool. Give the worker its goal, relevant context, constraints and expected result. '
  + 'Use separate workers for genuinely independent assignments and keep tightly coupled steps together. '
  + 'Respect the user’s instructions, the session’s tool permissions, and requests to wait for approval. '
  + 'Track actual worker results and report the outcome or blocking decision back in this conversation.'

export function installNodDelegation(ctx: Context): void {
  ctx.inject(['systemPrompt', 'tools'], (scope) => {
    scope.systemPrompt.section({
      name: 'nod:main-conversation',
      order: scope.systemPrompt.getSectionOrder('TOOL_SUBAGENT'),
      interpolate: false,
      text: ({ agent, toolStep }) => {
        if (!agent || agent.session.header.parentSession || !scope.workspaceRegistry.list().some(ws => assistantId(ws.id) === agent.id)) return ''
        const allowed = ['subagent', 'subagent_fork'].some((name) => {
          const definition = scope.tools.get(name, agent)
          return definition !== undefined && (!toolStep || toolStep.declares(definition))
        })
        return allowed ? routing : ''
      },
    })
  })
}
