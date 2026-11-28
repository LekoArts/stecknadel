import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** The subset of Electron's `safeStorage` used here (injected so it can be mocked). */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  encryptString(plain: string): Buffer
  decryptString(encrypted: Buffer): string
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

  constructor(
    private readonly file: string,
    private readonly storage: SafeStorageLike,
  ) {}

  available(): boolean {
    return this.storage.isEncryptionAvailable()
  }

  async setKey(key: string): Promise<void> {
    if (!this.storage.isEncryptionAvailable()) throw new SecretsUnavailableError()
    const encrypted = this.storage.encryptString(key)
    await mkdir(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    await writeFile(tmp, encrypted, { mode: 0o600 })
    await rename(tmp, this.file)
    this.cached = key
  }

  async getKey(): Promise<string | null> {
    if (this.cached !== null) return this.cached
    this.pending ??= this.decryptStored().finally(() => {
      this.pending = null
    })
    const key = await this.pending
    // A `setKey` during the decrypt already saved a newer key; keep that one.
    if (key !== null && this.cached === null) this.cached = key
    return this.cached ?? key
  }

  private async decryptStored(): Promise<string | null> {
    if (!this.storage.isEncryptionAvailable()) return null
    let encrypted: Buffer
    try {
      encrypted = await readFile(this.file)
    } catch {
      return null
    }
    try {
      return this.storage.decryptString(encrypted)
    } catch {
      return null // e.g. encrypted under another OS user or keychain, or the user denied access
    }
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
    this.cached = null
    this.pending = null
    await rm(this.file, { force: true })
  }
}
