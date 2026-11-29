// @vitest-environment jsdom

import type { SessionSummary } from '@shared/session'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OpenSessionButton } from './OpenSessionButton'

afterEach(cleanup)

const summary = (over: Partial<SessionSummary> = {}): SessionSummary => ({
  id: '0b0c1d2e-3f40-4152-8637-48495a6b7c8d',
  name: 'Japan 2026',
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_100_000_000,
  folderName: 'Trip photos',
  track: null,
  writes: [],
  ...over,
})

describe('OpenSessionButton', () => {
  it('lists saved sessions with what they hold', async () => {
    render(
      <OpenSessionButton
        sessions={[summary(), summary({ id: 'second', name: 'Seoul', folderName: 'Seoul photos' })]}
        onOpen={() => {}}
      />,
    )
    fireEvent.click(screen.getByTestId('open-session'))
    expect(await screen.findByText('Japan 2026')).toBeTruthy()
    expect(screen.getByText('Seoul')).toBeTruthy()
  })

  it('opens the session that was chosen', async () => {
    const onOpen = vi.fn()
    render(<OpenSessionButton sessions={[summary({ id: 'trip-1' })]} onOpen={onOpen} />)
    fireEvent.click(screen.getByTestId('open-session'))
    fireEvent.click(await screen.findByText('Japan 2026'))
    expect(onOpen).toHaveBeenCalledWith('trip-1')
  })
})
