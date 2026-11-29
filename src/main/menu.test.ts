import { beforeEach, describe, expect, it, vi } from 'vitest'

interface Item {
  label?: string
  accelerator?: string
  enabled?: boolean
  role?: string
  type?: string
  click?: () => void
  submenu?: Item[]
}

const shown: Item[][] = []

vi.mock('electron', () => ({
  Menu: {
    buildFromTemplate: (template: Item[]) => template,
    setApplicationMenu: (template: Item[]) => shown.push(template),
  },
}))

const { installMenu, setFileMenuState } = await import('./menu')

const menu = (): Item => (shown.at(-1) ?? []).find((item) => item.label === 'File') as Item
const item = (label: string): Item =>
  (menu().submenu ?? []).find((entry) => entry.label === label) as Item

const closed = { canNewSession: false, canOpenFolder: true, canChangeTrack: false, canWrite: false }
const open = { canNewSession: true, canOpenFolder: true, canChangeTrack: true, canWrite: true }

beforeEach(() => {
  shown.length = 0
})

describe.skipIf(process.platform !== 'darwin')('File menu', () => {
  it('offers the trip actions above Close', () => {
    installMenu(
      () => {},
      () => {},
      () => {},
      open,
    )
    const items = menu().submenu ?? []
    expect(items.map((entry) => entry.label ?? entry.role ?? entry.type)).toEqual([
      'New Session',
      'Open Folder…',
      'Change Track…',
      'separator',
      'Write…',
      'separator',
      'close',
    ])
    expect(item('New Session').accelerator).toBe('Cmd+N')
    expect(item('Open Folder…').accelerator).toBe('Cmd+O')
    expect(item('Change Track…').accelerator).toBe('Cmd+Shift+T')
    expect(item('Write…').accelerator).toBe('Cmd+Shift+W')
  })

  it('disables what cannot work yet', () => {
    installMenu(
      () => {},
      () => {},
      () => {},
      closed,
    )
    expect(item('New Session').enabled).toBe(false)
    expect(item('Open Folder…').enabled).toBe(true)
    expect(item('Change Track…').enabled).toBe(false)
    expect(item('Write…').enabled).toBe(false)
  })

  it('follows the window as it changes, without new callbacks', () => {
    const commands: string[] = []
    installMenu(
      () => {},
      () => {},
      (command) => commands.push(command),
      closed,
    )
    setFileMenuState(open)
    expect(item('Write…').enabled).toBe(true)
    item('Write…').click?.()
    item('Open Folder…').click?.()
    expect(commands).toEqual(['write', 'open-folder'])
  })
})
