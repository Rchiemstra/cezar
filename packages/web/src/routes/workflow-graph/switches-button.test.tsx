import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/api/query-client'

import { SwitchesButton } from './switches-button'

type Values = { switches: Record<string, unknown>[]; problem?: string }
let state: Values
let refuse: boolean
const puts: [string, unknown][] = []

beforeEach(() => {
  refuse = false
  puts.length = 0
  state = {
    switches: [
      { key: 'pause', on: false, label: 'Pause', help: 'Hold every task', group: 'Flow', alert: true },
      { key: 'codex', on: true, label: 'Codex', group: 'Agents' },
    ],
  }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(new URL(String(input), 'http://localhost'), init)
      if (request.method === 'PUT') {
        const key = request.url.split('/').pop() ?? ''
        const body = (await request.json()) as { on: boolean }
        puts.push([key, body])
        if (refuse) return Response.json({ error: 'disk full' }, { status: 500 })
        state = { switches: state.switches.map((s) => (s.key === key ? { ...s, on: body.on } : s)) }
      }
      return Response.json(state)
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const show = () =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <SwitchesButton />
    </QueryClientProvider>,
  )

describe('SwitchesButton', () => {
  it('flips a switch and names a pause on the closed button', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Switches' }))
    expect(screen.getByRole('switch', { name: 'Codex' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('switch', { name: 'Pause' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Pause' }).getAttribute('aria-checked')).toBe('true'))
    expect(puts).toEqual([['pause', { on: true }]])
    await waitFor(() => expect(document.querySelector('[data-slot="workflow-switches"]')?.textContent).toContain('· Pause'))
  })

  it('goes back to the real value when the change fails', async () => {
    refuse = true
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Switches' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Codex' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Codex' }).hasAttribute('disabled')).toBe(false))
    expect(screen.getByRole('switch', { name: 'Codex' }).getAttribute('aria-checked')).toBe('true')
  })

  it('shows what is wrong with an unusable file', async () => {
    state = { switches: [], problem: 'switches.json is broken' }
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Switches' }))
    expect(screen.getByRole('alert').textContent).toContain('switches.json is broken')
  })

  it('shows nothing in a project without switches', async () => {
    state = { switches: [] }
    const { container } = show()
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(container.textContent).toBe('')
  })
})
