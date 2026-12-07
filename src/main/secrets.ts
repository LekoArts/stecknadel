import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** The subset of Electron's `safeStorage` used here (injected so it can be mocked). */
export interface SafeStorageLike {
  isAsyncEncryptionAvailable(): Promise<boolean>
  encryptStringAsync(plain: string): Promise<Buffer>
  decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>
}

/**
 * Stand-in for Electron's `safeStorage` in the packaged-app tests. macOS keeps one keychain item
 * per app name, and every rebuilt (ad-hoc signed) test app is a new code identity, so asking the
 * keychain would pop a login-password dialog on each run. Tests only need a round-trip.
 */
export const testSafeStorage: SafeStorageLike = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (plain) => Buffer.from(plain, 'utf8'),
  decryptStringAsync: async (encrypted) => ({
    result: encrypted.toString('utf8'),
    shouldReEncrypt: false,
  }),
}

export class SecretsUnavailableError extends Error {
  constructor() {
    super(
      'This computer offers no secure storage for the API key (the OS keychain is unavailable), so Stecknadel won’t save it',
    )
  }
}

/**
 * The Dawarich API key, encrypted with the OS keychain via `safeStorage` in `secrets.bin`. The key
 * only ever leaves main as the bearer header; the renderer sees `hasKey()`.
 */
export class Secrets {
  /** Decrypted once per run: every decrypt asks the OS keychain, which may prompt the user. */
  private cached: string | null = null
  /** A decrypt in flight, shared by everything that asks while the keychain prompt is open. */
  private pending: Promise<string | null> | null = null
  /** Bumped by `setKey` and `clearKey`, so a read that was already running can't cache a stale key. */
  private generation = 0
  /**
   * What the keychain said the last time it was asked. Asking starts the keychain, which can
   * prompt on macOS, so it is only learned when a key is saved or used, never at startup.
   */
  private availability: boolean | null = null
  /** Saves, clears and re-encryptions of `secrets.bin`, one at a time and in the order asked. */
  private disk: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly file: string,
    private readonly storage: SafeStorageLike,
  ) {}

  /** Whether secure storage works, as far as is known: assumed so until the keychain says no. */
  available(): boolean {
    return this.availability ?? true
  }

  private async checkAvailable(): Promise<boolean> {
    this.availability = await this.storage.isAsyncEncryptionAvailable()
    return this.availability
  }

  async setKey(key: string): Promise<void> {
    // The whole save takes its turn, encryption included: a save that was asked first must not
    // land after a later clear or save just because the keychain answered it slower.
    await this.exclusive(async () => {
      if (!(await this.checkAvailable())) throw new SecretsUnavailableError()
      await this.store(await this.storage.encryptStringAsync(key))
      this.generation++
      this.pending = null
      this.cached = key
    })
  }

  async getKey(): Promise<string | null> {
    if (this.cached !== null) return this.cached
    const generation = this.generation
    this.pending ??= this.decryptStored(generation).finally(() => {
      // Only the read this generation started may clear the slot; a newer read owns it otherwise.
      if (generation === this.generation) this.pending = null
    })
    const key = await this.pending
    // A key saved or cleared while the keychain was answering wins over this read.
    if (generation !== this.generation) return this.cached
    if (key !== null) this.cached = key
    return this.cached
  }

  private exclusive<T>(change: () => Promise<T>): Promise<T> {
    const done = this.disk.then(change)
    this.disk = done.catch(() => undefined)
    return done
  }

  /** Only called inside `exclusive`, so no two writes share the temp file. */
  private async store(encrypted: Buffer): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    await writeFile(tmp, encrypted, { mode: 0o600 })
    await rename(tmp, this.file)
  }

  /** `generation` is the one the read started under, before the file was opened. */
  private async decryptStored(generation: number): Promise<string | null> {
    if (!(await this.checkAvailable())) return null
    let encrypted: Buffer
    try {
      encrypted = await readFile(this.file)
    } catch {
      return null
    }
    let decrypted: { result: string; shouldReEncrypt: boolean }
    try {
      decrypted = await this.storage.decryptStringAsync(encrypted)
    } catch {
      return null // e.g. encrypted under another OS user or keychain, or the user denied access
    }
    // The OS rotated its key: store the key again under the new one. A save or clear since the
    // read started wins (checked at the commit, inside the lock), and a failed rewrite leaves the
    // old file, which still decrypts.
    if (decrypted.shouldReEncrypt && generation === this.generation) {
      try {
        const fresh = await this.storage.encryptStringAsync(decrypted.result)
        await this.exclusive(async () => {
          if (generation === this.generation) await this.store(fresh)
        })
      } catch {}
    }
    return decrypted.result
  }

  /**
   * Whether a key is saved. The file alone answers it: decrypting would unlock the OS keychain,
   * which asks the user for their password on macOS. Only using the key should cost that.
   */
  async hasKey(): Promise<boolean> {
    try {
      return (await stat(this.file)).size > 0
    } catch {
      return false
    }
  }

  async clearKey(): Promise<void> {
    // Bump before and after the removal: a read that started while the file was disappearing must
    // not outlive the deletion either.
    this.forget()
    await this.exclusive(() => rm(this.file, { force: true }))
    this.forget()
  }

  /** Drops the cached key and any read that is still running. */
  private forget(): void {
    this.generation++
    this.pending = null
    this.cached = null
  }
}
