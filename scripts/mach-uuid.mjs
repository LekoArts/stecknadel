// electron-builder afterPack hook (macOS): give the app's executables their own Mach-O UUIDs.
//
// electron-builder ships Electron's prebuilt executables, so Stecknadel's main binary has the same
// LC_UUID as every other app on this Electron release. macOS's Local Network privacy identifies a
// program partly by that UUID, so it can apply another Electron app's decision to Stecknadel and
// never ask: connections to a Dawarich server at home then fail with EHOSTUNREACH. The new UUID
// depends only on the app id and the executable's name, never on Electron's: macOS keeps the
// permission the user gave for a UUID, and an upgrade that changes it silently loses that
// permission (it neither asks again nor connects). The cost: every release shares these UUIDs, so
// they can't tell crash symbols of different releases apart. Runs before
// signing. Each patched file is re-signed ad hoc on its own too, like Electron ships it, for the
// builds electron-builder doesn't sign (pull requests, `-c.mac.identity=null`): an executable
// with a broken signature still launches there, but macOS refuses it the keychain.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'

const MH_MAGIC_64 = 0xfeedfacf
const LC_UUID = 0x1b

/** Replaces the LC_UUID of a thin 64-bit little-endian Mach-O with one derived from `name` alone. */
export function rewriteUuid(buffer, name) {
  if (buffer.length < 32 || buffer.readUInt32LE(0) !== MH_MAGIC_64) {
    throw new Error('Not a thin 64-bit Mach-O file')
  }
  const count = buffer.readUInt32LE(16)
  let offset = 32
  for (let i = 0; i < count; i++) {
    const cmd = buffer.readUInt32LE(offset)
    const size = buffer.readUInt32LE(offset + 4)
    if (cmd === LC_UUID) {
      const old = Buffer.from(buffer.subarray(offset + 8, offset + 24))
      const uuid = createHash('sha256').update(name).digest().subarray(0, 16)
      uuid[6] = (uuid[6] & 0x0f) | 0x50 // RFC 4122 version 5 style, variant 1
      uuid[8] = (uuid[8] & 0x3f) | 0x80
      uuid.copy(buffer, offset + 8)
      return { from: formatUuid(old), to: formatUuid(uuid) }
    }
    offset += size
  }
  throw new Error('No LC_UUID load command')
}

function formatUuid(bytes) {
  const h = Buffer.from(bytes).toString('hex').toUpperCase()
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export default async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return
  const { id: appId, productFilename } = context.packager.appInfo
  const app = join(context.appOutDir, `${productFilename}.app`)
  const executables = [join(app, 'Contents/MacOS', productFilename)]
  const frameworks = join(app, 'Contents/Frameworks')
  for (const entry of await readdir(frameworks)) {
    if (!entry.endsWith('.app')) continue
    executables.push(join(frameworks, entry, 'Contents/MacOS', entry.slice(0, -'.app'.length)))
  }
  for (const file of executables) {
    const buffer = await readFile(file)
    rewriteUuid(buffer, `${appId}/${basename(file)}`)
    await writeFile(file, buffer)
    await promisify(execFile)('codesign', ['--force', '--sign', '-', file])
  }
}
