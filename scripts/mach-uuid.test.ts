import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { rewriteUuid } from './mach-uuid.mjs'

const electron = join(
  __dirname,
  '../node_modules/electron/dist/Electron.app/Contents/MacOS/Electron',
)

describe.runIf(process.platform === 'darwin')('rewriteUuid', () => {
  it('gives the executable a UUID that depends only on the name it is given, and changes nothing else', () => {
    const original = readFileSync(electron)
    const a = Buffer.from(original)
    const b = Buffer.from(original)
    const changeA = rewriteUuid(a, 'com.lekoarts.stecknadel')
    const changeB = rewriteUuid(b, 'com.example.other')
    expect(changeA.to).not.toBe(changeA.from)
    expect(changeA.to).not.toBe(changeB.to)
    expect(rewriteUuid(Buffer.from(original), 'com.lekoarts.stecknadel').to).toBe(changeA.to)
    // Another Electron release has another UUID; ours must stay the same so macOS keeps the
    // Local Network permission across the upgrade.
    const otherElectron = Buffer.from(original)
    rewriteUuid(otherElectron, 'com.example.previous-electron')
    expect(rewriteUuid(otherElectron, 'com.lekoarts.stecknadel').to).toBe(changeA.to)
    const differing = [...a.keys()].filter((i) => a[i] !== original[i])
    expect(differing.length).toBeGreaterThan(0)
    expect(Math.max(...differing) - Math.min(...differing)).toBeLessThan(16)
  })

  it('keeps the UUIDs installed copies already have', () => {
    // macOS ties the Local Network permission to these: changing them makes users grant it again.
    const uuid = (name: string) => rewriteUuid(Buffer.from(readFileSync(electron)), name).to
    expect(uuid('com.lekoarts.stecknadel/Stecknadel')).toBe('9387E8CC-A267-53F4-9F6E-855BF04BE0A0')
    expect(uuid('com.lekoarts.stecknadel/Stecknadel Helper')).toBe(
      '027050D6-6C97-5B3F-B218-F1EC0ABDEEBD',
    )
  })

  it('refuses a file that is not a 64-bit Mach-O', () => {
    expect(() => rewriteUuid(Buffer.from('#!/bin/sh\n'.padEnd(64)), 'x')).toThrow(/Mach-O/)
  })
})
