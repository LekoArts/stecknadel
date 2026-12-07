import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type SafeStorageLike, Secrets, SecretsUnavailableError, testSafeStorage } from './secrets'

const KEY = 'dawarich-secret-key'

const encrypt = (plain: string, prefix = 'enc:'): Buffer =>
  Buffer.from(`${prefix}${Buffer.from(plain).toString('base64')}`)
const decrypt = (encrypted: Buffer): string => {
  const s = encrypted.toString()
  const prefix = /^(enc|old):/.exec(s)
  if (!prefix) throw new Error('bad ciphertext')
  return Buffer.from(s.slice(4), 'base64').toString()
}

const fakeStorage = (available = true): SafeStorageLike => ({
  isAsyncEncryptionAvailable: async () => available,
  encryptStringAsync: async (plain) => encrypt(plain),
  decryptStringAsync: async (encrypted) => ({
    result: decrypt(encrypted),
    shouldReEncrypt: encrypted.toString().startsWith('old:'),
  }),
})

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'steck-secrets-'))
})
afterEach(() => rm(dir, { recursive: true, force: true }))

describe('Secrets', () => {
  it('round-trips through the test storage without the OS keychain', async () => {
    const secrets = new Secrets(join(dir, 'secrets.bin'), testSafeStorage)
    expect(secrets.available()).toBe(true)
    await secrets.setKey(KEY)
    expect(await secrets.getKey()).toBe(KEY)
  })

  it('round-trips the key through safeStorage, never storing it in plain text', async () => {
    const file = join(dir, 'userData/secrets.bin')
    const secrets = new Secrets(file, fakeStorage())
    expect(await secrets.hasKey()).toBe(false)
    await secrets.setKey(KEY)
    expect(await secrets.getKey()).toBe(KEY)
    expect(await secrets.hasKey()).toBe(true)
    expect((await readFile(file)).toString()).not.toContain(KEY)
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600)
    await secrets.clearKey()
    expect(await secrets.hasKey()).toBe(false)
  })

  it('refuses to save when the OS offers no secure storage', async () => {
    const secrets = new Secrets(join(dir, 'secrets.bin'), fakeStorage(false))
    // Unknown until the keychain is asked, which only saving or using the key does.
    expect(secrets.available()).toBe(true)
    await expect(secrets.setKey(KEY)).rejects.toThrow(SecretsUnavailableError)
    expect(secrets.available()).toBe(false)
    await expect(stat(join(dir, 'secrets.bin'))).rejects.toThrow()
    expect(await secrets.getKey()).toBeNull()
  })

  it('treats an undecryptable file as no key, but still reports a saved one', async () => {
    const file = join(dir, 'secrets.bin')
    await new Secrets(file, fakeStorage()).setKey(KEY)
    const other = new Secrets(file, {
      ...fakeStorage(),
      decryptStringAsync: async () => {
        throw new Error('wrong keychain')
      },
    })
    expect(await other.getKey()).toBeNull()
    // Saving is not reading: the file is there, so the UI must not claim there is no key.
    expect(await other.hasKey()).toBe(true)
  })

  it('answers hasKey without unlocking the keychain, and decrypts once per run', async () => {
    const file = join(dir, 'secrets.bin')
    const decrypts: Buffer[] = []
    const storage: SafeStorageLike = {
      ...fakeStorage(),
      decryptStringAsync: (encrypted) => {
        decrypts.push(encrypted)
        return fakeStorage().decryptStringAsync(encrypted)
      },
    }
    await new Secrets(file, fakeStorage()).setKey(KEY)
    const secrets = new Secrets(file, storage)
    expect(await secrets.hasKey()).toBe(true)
    expect(decrypts).toHaveLength(0)
    expect(await secrets.getKey()).toBe(KEY)
    expect(await secrets.getKey()).toBe(KEY)
    expect(decrypts).toHaveLength(1)
  })

  it('decrypts once when several callers ask before the keychain answers', async () => {
    const file = join(dir, 'secrets.bin')
    let decrypts = 0
    const storage: SafeStorageLike = {
      ...fakeStorage(),
      decryptStringAsync: (encrypted) => {
        decrypts++
        return fakeStorage().decryptStringAsync(encrypted)
      },
    }
    await new Secrets(file, fakeStorage()).setKey(KEY)
    const secrets = new Secrets(file, storage)
    expect(await Promise.all([secrets.getKey(), secrets.getKey(), secrets.getKey()])).toEqual([
      KEY,
      KEY,
      KEY,
    ])
    expect(decrypts).toBe(1)
  })

  it('does not resurrect the key when it is cleared while the keychain answers', async () => {
    const file = join(dir, 'secrets.bin')
    await new Secrets(file, fakeStorage()).setKey(KEY)
    const base = fakeStorage()
    let secrets: Secrets
    secrets = new Secrets(file, {
      ...base,
      decryptStringAsync: (encrypted) => {
        // Clearing the key while the keychain dialog is open must win over the read.
        void secrets.clearKey()
        return base.decryptStringAsync(encrypted)
      },
    })
    expect(await secrets.getKey()).toBeNull()
    expect(await secrets.getKey()).toBeNull()
    expect(await secrets.hasKey()).toBe(false)
  })

  it('never asks the keychain until the key is saved or used', async () => {
    const file = join(dir, 'secrets.bin')
    await new Secrets(file, fakeStorage()).setKey(KEY)
    let asked = 0
    const secrets = new Secrets(file, {
      ...fakeStorage(),
      isAsyncEncryptionAvailable: async () => {
        asked++
        return true
      },
    })
    expect(secrets.available()).toBe(true)
    expect(await secrets.hasKey()).toBe(true)
    expect(asked).toBe(0)
    expect(await secrets.getKey()).toBe(KEY)
    expect(asked).toBe(1)
  })

  it('stores the key again when the OS rotated its encryption key', async () => {
    const file = join(dir, 'secrets.bin')
    await writeFile(file, encrypt(KEY, 'old:'))
    const secrets = new Secrets(file, fakeStorage())
    expect(await secrets.getKey()).toBe(KEY)
    expect((await readFile(file)).toString()).toBe(encrypt(KEY).toString())
  })

  it('returns the newest key after a replace and none after a clear', async () => {
    const file = join(dir, 'secrets.bin')
    const secrets = new Secrets(file, fakeStorage())
    await secrets.setKey('first-key')
    expect(await secrets.getKey()).toBe('first-key')
    await secrets.setKey('second-key')
    expect(await secrets.getKey()).toBe('second-key')
    expect(await new Secrets(file, fakeStorage()).getKey()).toBe('second-key')
    await secrets.clearKey()
    expect(await secrets.getKey()).toBeNull()
  })
})
