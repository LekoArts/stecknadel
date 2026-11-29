import type { CameraMenuAction } from '@shared/ipc'
import type { CameraSummary } from '@shared/library'
import { type BrowserWindow, clipboard, Menu, type MenuItemConstructorOptions } from 'electron'

/**
 * A camera row's context menu: the body's serial as a heading — the row itself only names the
 * model — then renaming the camera and copying the serial.
 */
export function cameraMenuTemplate(
  camera: Pick<CameraSummary, 'serial'>,
  onAction: (action: CameraMenuAction) => void,
): MenuItemConstructorOptions[] {
  return [
    {
      label: camera.serial ? `Serial number ${camera.serial}` : 'No serial number',
      enabled: false,
    },
    { type: 'separator' },
    // An item that asks for more input ends in an ellipsis.
    { label: 'Rename…', click: () => onAction('rename') },
    {
      label: 'Copy serial number',
      enabled: camera.serial !== null,
      click: () => onAction('copy'),
    },
  ]
}

/** Shows the menu at the pointer; resolves with what the user picked, or null when dismissed. */
export function showCameraMenu(
  window: BrowserWindow,
  camera: CameraSummary,
): Promise<CameraMenuAction | null> {
  return new Promise((resolve) => {
    let action: CameraMenuAction | null = null
    const menu = Menu.buildFromTemplate(
      cameraMenuTemplate(camera, (chosen) => {
        action = chosen
        if (chosen === 'copy' && camera.serial) clipboard.writeText(camera.serial)
      }),
    )
    menu.popup({ window, callback: () => resolve(action) })
  })
}
