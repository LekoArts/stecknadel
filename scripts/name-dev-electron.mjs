// `pnpm dev` and `pnpm start` run the stock Electron.app, whose bundle name is what macOS shows in
// the menu bar (app.setName can't change it). Rename the local copy so it reads "Stecknadel".
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const NAME = 'Stecknadel'

function read(plist, key) {
  try {
    return execFileSync('/usr/libexec/PlistBuddy', ['-c', `Print :${key}`, plist])
      .toString()
      .trim()
  } catch {
    return null
  }
}

if (process.platform === 'darwin') {
  const executable = createRequire(import.meta.url)('electron')
  const plist = join(executable, '../../Info.plist')
  if (existsSync(plist)) {
    for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
      // Reinstalling Electron resets the bundle, so only touch a plist that still says otherwise.
      if (read(plist, key) === NAME) continue
      const command =
        read(plist, key) === null ? `Add :${key} string ${NAME}` : `Set :${key} ${NAME}`
      execFileSync('/usr/libexec/PlistBuddy', ['-c', command, plist])
    }
  }
}
