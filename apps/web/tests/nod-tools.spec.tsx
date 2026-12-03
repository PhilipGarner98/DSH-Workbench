// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { HarnessApps, HarnessUsage } from '../src/nod/harness-tools'
import { usePageData } from '../src/nod/web/hooks/use-page-data'
import { readChatReadCursor, writeChatReadCursor } from '../src/nod/web/lib/chat-unread'

vi.mock('../src/nod/web/hooks/use-page-data', () => ({ usePageData: vi.fn() }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function supply(data: unknown[]) {
  vi.mocked(usePageData).mockReturnValue({
    data, loading: false, refreshing: false, error: '', refresh: vi.fn(), update: vi.fn(),
  })
}

it('filters enabled plugins and opens their encoded native management links', () => {
  supply([
    { name: '@team/mail', title: 'Mail', enabled: true },
    { name: 'calendar', title: 'Calendar', enabled: false },
  ])
  render(<HarnessApps />)
  expect(screen.getByRole('link', { name: 'Manage Mail' }).getAttribute('href')).toBe('/?harness=1&plugins=%40team%2Fmail')
  fireEvent.click(screen.getByRole('tab', { name: /Enabled/ }))
  expect(screen.queryByRole('heading', { name: 'Calendar' })).toBeNull()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'absent' } })
  expect(screen.getByRole('heading', { name: 'No matching plugins' })).toBeTruthy()
})

it('opens measured session usage including disjoint cache-read and cache-write token counts', () => {
  supply([{ id: 'a', title: 'Assistant', updatedAt: 0, cached: true,
    usage: { uncachedInputTokens: 25, cacheWriteTokens: 5, cacheReadTokens: 70, outputTokens: 1 } }])
  render(<HarnessUsage />)
  fireEvent.click(screen.getByRole('button', { name: /Assistant/ }))
  expect(screen.getByText('70%')).toBeTruthy()
  expect(screen.getByText('101')).toBeTruthy()
  expect(screen.getByText('Last saved measurement')).toBeTruthy()
})

it('skips upstream connection-catalog requests on mount, focus and refresh for a Harness host', async () => {
  const { usePageData: useActualPageData } = await vi.importActual<typeof import('../src/nod/web/hooks/use-page-data')>(
    '../src/nod/web/hooks/use-page-data',
  )
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  const { result } = renderHook(() => useActualPageData('/api/apps', false))
  fireEvent.focus(window)
  await act(() => result.current.refresh())
  expect(result.current.loading).toBe(false)
  expect(fetcher).not.toHaveBeenCalled()
})

it('persists and restores read markers for a Harness event sequence', async () => {
  const cursor = { createdAt: '2026-12-03T20:00:00.000Z', messageIds: ['assistant-workspace:message:78'] }
  await writeChatReadCursor('host', 'assistant-workspace', cursor)
  expect(await readChatReadCursor('host', 'assistant-workspace')).toEqual(cursor)
})
