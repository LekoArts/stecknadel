// @vitest-environment jsdom

import type { CameraSummary } from '@shared/library'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CameraList } from './CameraList'

const menu = vi.fn<(input: { key: string }) => Promise<'rename' | 'copy' | null>>()

beforeEach(() => {
  menu.mockReset()
  ;(window as unknown as { stecknadel: unknown }).stecknadel = { cameraMenu: menu }
})

afterEach(cleanup)

const camera: CameraSummary = {
  key: 'serial:FUJIFILM|3A006341',
  name: 'X-T5',
  defaultName: 'X-T5',
  make: 'FUJIFILM',
  model: 'X-T5',
  serial: '3A006341',
  count: 2,
  formats: ['RAF'],
  recordsOffsets: true,
}

const renderList = (onRename = vi.fn(async () => {})): ReturnType<typeof vi.fn> => {
  render(
    <CameraList
      cameras={[camera]}
      timeLabels={new Map()}
      total={2}
      selectedKey={null}
      onSelect={() => {}}
      onRename={onRename}
    />,
  )
  return onRename
}

describe('CameraList', () => {
  it('names the camera without the serial and has no rename button', () => {
    renderList()
    expect(screen.getByTestId('camera-name').textContent).toBe('X-T5')
    expect(screen.queryByRole('button', { name: /^Rename/ })).toBeNull()
  })

  it('opens the native menu on right-click instead of selecting the camera', () => {
    const onRename = renderList()
    const select = vi.fn()
    const row = screen.getByTestId('camera-name').closest('button')
    if (!row) throw new Error('row not found')
    row.addEventListener('click', select)

    menu.mockResolvedValue(null)
    fireEvent.contextMenu(row)
    expect(menu).toHaveBeenCalledWith({ key: camera.key })
    expect(select).not.toHaveBeenCalled()
    expect(onRename).not.toHaveBeenCalled()
  })

  it('renames in place when the menu returns rename', async () => {
    const onRename = renderList()
    menu.mockResolvedValue('rename')

    fireEvent.contextMenu(screen.getByTestId('camera-name'))
    const field = await screen.findByRole('textbox', { name: /^Name for X-T5$/ })
    fireEvent.change(field, { target: { value: 'Travel X-T5' } })
    const form = field.closest('form')
    if (!form) throw new Error('form not found')
    fireEvent.submit(form)

    await waitFor(() => expect(onRename).toHaveBeenCalledWith(camera.key, 'Travel X-T5'))
  })

  it('opens the menu from the keyboard, without renaming', async () => {
    renderList()
    menu.mockResolvedValue('copy')
    const row = screen.getByTestId('camera-name').closest('button')
    if (!row) throw new Error('row not found')
    row.focus()
    fireEvent.keyDown(row, { key: 'F10', shiftKey: true })
    expect(menu).toHaveBeenCalledWith({ key: camera.key })
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  })
})
