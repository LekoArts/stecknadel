import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type SafeStorageLike, Secrets, SecretsUnavailableError, testSafeStorage } from './secrets'

const KEY = 'dawarich-secret-key'

const fakeStorage = (available = true): SafeStorageLike => ({
  isEncryptionAvailable: () => available,
  encryptString: (plain) => Buffer.from(`enc:${Buffer.from(plain).toString('base64')}`),
  decryptString: (encrypted) => {
    const s = encrypted.toString()
    if (!s.startsWith('enc:')) throw new Error('bad ciphertext')
    return Buffer.from(s.slice(4), 'base64').toString()
  },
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
    expect(secrets.available()).toBe(false)
    await expect(secrets.setKey(KEY)).rejects.toThrow(SecretsUnavailableError)
    await expect(stat(join(dir, 'secrets.bin'))).rejects.toThrow()
    expect(await secrets.getKey()).toBeNull()
  })

  it('treats an undecryptable file as no key, but still reports a saved one', async () => {
    const file = join(dir, 'secrets.bin')
    await new Secrets(file, fakeStorage()).setKey(KEY)
    const other = new Secrets(file, {
      ...fakeStorage(),
      decryptString: () => {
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
      decryptString: (encrypted) => {
        decrypts.push(encrypted)
        return fakeStorage().decryptString(encrypted)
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
      decryptString: (encrypted) => {
        decrypts++
        return fakeStorage().decryptString(encrypted)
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
      decryptString: (encrypted) => {
        // Clearing the key while the keychain dialog is open must win over the read.
        void secrets.clearKey()
        return base.decryptString(encrypted)
      },
    })
    expect(await secrets.getKey()).toBeNull()
    expect(await secrets.getKey()).toBeNull()
    expect(await secrets.hasKey()).toBe(false)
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
