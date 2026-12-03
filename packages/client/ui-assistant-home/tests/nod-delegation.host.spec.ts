import { expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { PromptSection } from '@deepseek-ai/dsh-system-prompt'
import { installNodDelegation } from '../src/nod/delegation.ts'

it('offers stable delegation guidance only to the primary with a permitted native tool at the current step', () => {
  const definition = { name: 'subagent' }
  const register = vi.fn<(section: PromptSection) => void>()
  const get = vi.fn((name: string) => name === 'subagent' ? definition : undefined)
  const scope = { workspaceRegistry: { list: () => [{ id: 'my-workspace' }] }, tools: { get },
    systemPrompt: { getSectionOrder: () => 10, section: register } }
  installNodDelegation({ inject: (_deps: string[], callback: (ctx: unknown) => void) => callback(scope) } as unknown as Context)
  const provider = register.mock.calls[0]![0].text
  if (typeof provider !== 'function') throw new Error('Expected scoped prompt contribution.')
  const read = (id: string, permits = true, parent?: string) => provider({
    agent: { id, session: { header: { parentSession: parent } } }, toolStep: { declares: () => permits },
  } as unknown as Parameters<typeof provider>[0])
  const text = read('assistant-my-workspace')
  expect(text).toContain('delegate')
  expect(read('assistant-my-workspace')).toBe(text)
  expect(read('assistant-my-workspace', false)).toBe('')
  expect(read('nod-task-123')).toBe('')
  expect(read('assistant-my-workspace', true, 'parent')).toBe('')
  get.mockReturnValue(undefined)
  expect(read('assistant-my-workspace')).toBe('')
})
