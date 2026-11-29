import type { CameraSummary } from '@shared/library'
import type { BrowserWindow } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { cameraMenuTemplate, showCameraMenu } from './camera-menu'

const mocks = vi.hoisted(() => ({
  writeText: vi.fn(),
  buildFromTemplate: vi.fn(),
}))

vi.mock('electron', () => ({
  clipboard: { writeText: mocks.writeText },
  Menu: { buildFromTemplate: mocks.buildFromTemplate },
}))

const camera = {
  key: 'serial:FUJIFILM|3A006341',
  name: 'X-T5',
  defaultName: 'X-T5',
  make: 'FUJIFILM',
  model: 'X-T5',
  serial: '3A006341',
  count: 2,
  formats: ['RAF'],
  recordsOffsets: true,
} as CameraSummary

const item = (
  items: Electron.MenuItemConstructorOptions[],
  label: string,
): Electron.MenuItemConstructorOptions & { click: () => void } =>
  items.find((i) => i.label === label) as Electron.MenuItemConstructorOptions & {
    click: () => void
  }

describe('cameraMenuTemplate', () => {
  it('heads the menu with the full serial, then the two actions', () => {
    const items = cameraMenuTemplate(camera, () => {})
    expect(items.map((i) => i.label ?? i.type)).toEqual([
      'Serial number 3A006341',
      'separator',
      'Rename…',
      'Copy serial number',
    ])
    expect(items[0].enabled).toBe(false)
  })

  it('copies the serial exactly as the file records it', async () => {
    const spaced = { ...camera, serial: '110 255 0 0 170 9' }
    expect(
      item(
        cameraMenuTemplate(spaced, () => {}),
        'Serial number 110 255 0 0 170 9',
      ),
    ).toBeDefined()
  })

  it('has no serial to show or copy for a camera keyed by model', () => {
    const items = cameraMenuTemplate({ ...camera, serial: null }, () => {})
    expect(items[0].label).toBe('No serial number')
    expect(item(items, 'Copy serial number').enabled).toBe(false)
  })

  it('reports the picked action', () => {
    const actions: string[] = []
    const items = cameraMenuTemplate(camera, (action) => actions.push(action))
    item(items, 'Rename…').click()
    item(items, 'Copy serial number').click()
    expect(actions).toEqual(['rename', 'copy'])
  })
})

describe('showCameraMenu', () => {
  const popup = (picked: string) => {
    mocks.buildFromTemplate.mockImplementation((items: Electron.MenuItemConstructorOptions[]) => ({
      popup: ({ callback }: { callback: () => void }) => {
        item(items, picked).click()
        callback()
      },
    }))
  }

  it('resolves with the action the user picked', async () => {
    popup('Rename…')
    await expect(showCameraMenu({} as BrowserWindow, camera)).resolves.toBe('rename')
  })

  it('puts the serial on the clipboard, then resolves', async () => {
    popup('Copy serial number')
    await expect(showCameraMenu({} as BrowserWindow, camera)).resolves.toBe('copy')
    expect(mocks.writeText).toHaveBeenCalledWith('3A006341')
    expect(mocks.writeText).toHaveBeenCalledTimes(1)
  })

  it('resolves null when the menu is dismissed', async () => {
    mocks.buildFromTemplate.mockImplementation(() => ({
      popup: ({ callback }: { callback: () => void }) => callback(),
    }))
    await expect(showCameraMenu({} as BrowserWindow, camera)).resolves.toBeNull()
    expect(mocks.writeText).not.toHaveBeenCalled()
  })
})
