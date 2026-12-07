import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type SafeStorageLike, Secrets, SecretsUnavailableError, testSafeStorage } from './secrets'

/** Lets a test hold the next `rename` or `readFile` Secrets makes, to pin down an interleaving. */
const held = vi.hoisted(() => ({
  rename: null as null | (() => Promise<void>),
  readFile: null as null | (() => Promise<void>),
}))
vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  const once = async (name: 'rename' | 'readFile'): Promise<void> => {
    const wait = held[name]
    held[name] = null
    await wait?.()
  }
  return {
    ...fs,
    rename: async (...args: Parameters<typeof fs.rename>) => {
      await once('rename')
      return fs.rename(...args)
    },
    // Held after reading: the caller has the bytes in hand but hasn't seen them yet.
    readFile: (async (...args: Parameters<typeof fs.readFile>) => {
      const bytes = await fs.readFile(...args)
      await once('readFile')
      return bytes
    }) as typeof fs.readFile,
  }
})

/** Holds the next call to `name` until `release`; `reached` resolves when it is waiting. */
const hold = (name: 'rename' | 'readFile') => {
  let release = (): void => {}
  let arrived = (): void => {}
  const reached = new Promise<void>((r) => {
    arrived = r
  })
  const gate = new Promise<void>((r) => {
    release = r
  })
  held[name] = async () => {
    arrived()
    await gate
  }
  return { reached, release: () => release() }
}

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
      decryptStringAsync: async (encrypted) => {
        // Clearing the key while the keychain dialog is open must win over the read.
        await secrets.clearKey()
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

  describe('a rotated key racing a save or clear', () => {
    afterEach(() => {
      held.rename = null
      held.readFile = null
    })

    it('does not bring a cleared key back', async () => {
      const file = join(dir, 'secrets.bin')
      await writeFile(file, encrypt(KEY, 'old:'))
      const secrets = new Secrets(file, fakeStorage())
      // The rewrite is about to put its file in place when the user clears the key.
      const commit = hold('rename')
      const read = secrets.getKey()
      await commit.reached
      const clear = secrets.clearKey()
      commit.release()
      await Promise.all([read, clear])
      expect(await secrets.hasKey()).toBe(false)
      expect(await new Secrets(file, fakeStorage()).getKey()).toBeNull()
    })

    it('does not overwrite a key saved meanwhile', async () => {
      const file = join(dir, 'secrets.bin')
      await writeFile(file, encrypt(KEY, 'old:'))
      const secrets = new Secrets(file, fakeStorage())
      const commit = hold('rename')
      const read = secrets.getKey()
      await commit.reached
      const save = secrets.setKey('new-key')
      commit.release()
      await Promise.all([read, save])
      expect(await secrets.getKey()).toBe('new-key')
      expect(await new Secrets(file, fakeStorage()).getKey()).toBe('new-key')
    })

    it('ignores a rotation found in a file read before a save replaced it', async () => {
      const file = join(dir, 'secrets.bin')
      await writeFile(file, encrypt(KEY, 'old:'))
      const secrets = new Secrets(file, fakeStorage())
      // The read has the old bytes in hand; a save lands before it decrypts them.
      const opened = hold('readFile')
      const read = secrets.getKey()
      await opened.reached
      await secrets.setKey('new-key')
      opened.release()
      await read
      expect(await new Secrets(file, fakeStorage()).getKey()).toBe('new-key')
    })
  })

  describe('saves and clears land in the order they were asked', () => {
    /** Storage whose next encryption waits until `release`. */
    const slowEncrypt = () => {
      let release = (): void => {}
      const gate = new Promise<void>((r) => {
        release = r
      })
      const base = fakeStorage()
      let first = true
      const storage: SafeStorageLike = {
        ...base,
        encryptStringAsync: async (plain) => {
          if (first) {
            first = false
            await gate
          }
          return base.encryptStringAsync(plain)
        },
      }
      return { storage, release: () => release() }
    }

    it('a clear after a slow save leaves no key', async () => {
      const file = join(dir, 'secrets.bin')
      const { storage, release } = slowEncrypt()
      const secrets = new Secrets(file, storage)
      const save = secrets.setKey(KEY)
      const clear = secrets.clearKey()
      release()
      await Promise.all([save, clear])
      expect(await secrets.getKey()).toBeNull()
      expect(await secrets.hasKey()).toBe(false)
    })

    it('a second save wins over a slower first one', async () => {
      const file = join(dir, 'secrets.bin')
      const { storage, release } = slowEncrypt()
      const secrets = new Secrets(file, storage)
      const first = secrets.setKey('first-key')
      const second = secrets.setKey('second-key')
      release()
      await Promise.all([first, second])
      expect(await secrets.getKey()).toBe('second-key')
      expect(await new Secrets(file, fakeStorage()).getKey()).toBe('second-key')
    })

    it('keeps working after a save fails', async () => {
      const file = join(dir, 'secrets.bin')
      let fail = true
      const base = fakeStorage()
      const secrets = new Secrets(file, {
        ...base,
        encryptStringAsync: async (plain) => {
          if (fail) {
            fail = false
            throw new Error('keychain locked')
          }
          return base.encryptStringAsync(plain)
        },
      })
      await expect(secrets.setKey(KEY)).rejects.toThrow('keychain locked')
      await secrets.setKey(KEY)
      expect(await new Secrets(file, fakeStorage()).getKey()).toBe(KEY)
      await secrets.clearKey()
      expect(await secrets.hasKey()).toBe(false)
    })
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
