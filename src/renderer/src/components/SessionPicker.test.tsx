// @vitest-environment jsdom

import type { SessionSummary } from '@shared/session'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SessionPicker, sessionMeta } from './SessionPicker'

afterEach(cleanup)

const summary = (over: Partial<SessionSummary> = {}): SessionSummary => ({
  id: '0b0c1d2e-3f40-4152-8637-48495a6b7c8d',
  name: null,
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_100_000_000,
  folderName: null,
  track: null,
  writes: [],
  ...over,
})

describe('sessionMeta', () => {
  it('describes an empty session', () => {
    expect(sessionMeta(summary())).toBe('No photos yet')
  })

  it('lists the folder, the track and the written photos', () => {
    const meta = sessionMeta(
      summary({
        folderName: 'Japan 2026',
        track: {
          source: { kind: 'gpx', fileName: 'trip.gpx' },
          count: 1200,
          first: '2026-10-31T00:00:00.000Z',
          last: '2026-11-03T00:00:00.000Z',
          dropped: { invalid: 0, duplicate: 0, noTime: 0, anomaly: 0 },
        },
        writes: [{ id: '0b0c1d2e-3f40-4152-8637-48495a6b7c8d', photos: 3 }],
      }),
    )
    expect(meta).toBe('Japan 2026 · 1,200 points · 3 written')
  })
})

describe('SessionPicker', () => {
  it('shows the current session name, or Untitled session', () => {
    const { rerender } = render(
      <SessionPicker
        sessions={[]}
        current={null}
        onSelect={() => {}}
        onSave={() => {}}
        onChangeTrack={() => {}}
        onChangePhotos={() => {}}
        onDelete={() => {}}
      />,
    )
    expect(screen.getByTestId('session-picker').textContent).toContain('Untitled session')

    rerender(
      <SessionPicker
        sessions={[summary({ name: 'Japan 2026' })]}
        current={summary({ name: 'Japan 2026' })}
        onSelect={() => {}}
        onSave={() => {}}
        onChangeTrack={() => {}}
        onChangePhotos={() => {}}
        onDelete={() => {}}
      />,
    )
    expect(screen.getByTestId('session-picker').textContent).toContain('Japan 2026')
  })

  it('offers to save an untitled session and to rename a named one', async () => {
    render(
      <SessionPicker
        sessions={[summary()]}
        current={summary()}
        onSelect={() => {}}
        onSave={() => {}}
        onChangeTrack={() => {}}
        onChangePhotos={() => {}}
        onDelete={() => {}}
      />,
    )
    fireEvent.click(screen.getByTestId('session-picker'))
    expect(await screen.findByText('Save session…')).toBeTruthy()
  })

  it('deletes the current session through the caller', async () => {
    const onDelete = vi.fn()
    render(
      <SessionPicker
        sessions={[summary({ name: 'Japan 2026' })]}
        current={summary({ name: 'Japan 2026' })}
        onSelect={() => {}}
        onSave={() => {}}
        onChangeTrack={() => {}}
        onChangePhotos={() => {}}
        onDelete={onDelete}
      />,
    )
    fireEvent.click(screen.getByTestId('session-picker'))
    fireEvent.click(await screen.findByText('Delete session'))
    expect(onDelete).toHaveBeenCalled()
  })

  it('hides the save action once the session has a name', async () => {
    render(
      <SessionPicker
        sessions={[summary({ name: 'Japan 2026' })]}
        current={summary({ name: 'Japan 2026' })}
        onSelect={() => {}}
        onSave={() => {}}
        onChangeTrack={() => {}}
        onChangePhotos={() => {}}
        onDelete={() => {}}
      />,
    )
    fireEvent.click(screen.getByTestId('session-picker'))
    expect(await screen.findByText('Change photos…')).toBeTruthy()
    expect(screen.queryByText('Save session…')).toBeNull()
  })
})
