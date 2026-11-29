import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import {
  emptySessionInputs,
  type SessionInputs,
  type SessionSummary,
  type SessionWrite,
  sessionInputsSchema,
} from '@shared/session'
import { summarizeTrack, type Track, type TrackSummary } from '@shared/track/types'
import { z } from 'zod'

const uuid = /^[0-9a-f-]{36}$/
const sha256Pattern = /^[0-9a-f]{64}$/

const sourceSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('gpx'), fileName: z.string().max(500) }),
  z.strictObject({
    kind: z.literal('dawarich'),
    start: z.string().max(40),
    end: z.string().max(40),
  }),
])

const droppedSchema = z.strictObject({
  invalid: z.number(),
  duplicate: z.number(),
  noTime: z.number(),
  anomaly: z.number(),
})

const trackSummarySchema = z.strictObject({
  source: sourceSchema,
  count: z.number().int().nonnegative(),
  first: z.string().max(40).nullable(),
  last: z.string().max(40).nullable(),
  dropped: droppedSchema,
})

const trackSchema = z.strictObject({
  points: z.array(
    z.strictObject({
      t: z.number(),
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
      ele: z.number().optional(),
    }),
  ),
  source: sourceSchema,
  dropped: droppedSchema,
})

const storedSchema = z.strictObject({
  version: z.literal(1),
  id: z.string().regex(uuid),
  /** Null while untitled. */
  name: z.string().min(1).max(100).nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
  /** The folder this session reads; main-only, never sent to the renderer. */
  folder: z.string().min(1).max(4096).nullable(),
  /**
   * A trip's track is thousands of points. The session keeps only its content hash and the
   * summary the picker shows; the points live in `dataDir/<sha256>.json` and are read when the
   * session is opened, never when the list is read.
   */
  track: z
    .strictObject({ hash: z.string().regex(sha256Pattern), summary: trackSummarySchema })
    .nullable(),
  inputs: sessionInputsSchema,
  writes: z
    .array(z.strictObject({ id: z.string().regex(uuid), photos: z.number().int().nonnegative() }))
    .max(1000),
})

export type StoredSession = z.infer<typeof storedSchema>

const hashTrack = (json: string): string => createHash('sha256').update(json).digest('hex')

/** The document put in the blob file: exactly what the hash covers. */
const trackDocument = (track: Track): string => JSON.stringify(track)

function summary(session: StoredSession): SessionSummary {
  return {
    id: session.id,
    name: session.name,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    folderName: session.folder === null ? null : basename(session.folder),
    track: session.track === null ? null : (session.track.summary as TrackSummary),
    writes: session.writes,
  }
}

export const sessionSummary = summary

/**
 * One small JSON file per session in `dir` (`<uuid>.json`), a pointer naming the current one,
 * and content-addressed track blobs in `dataDir`. Random IDs, like journal IDs: two sessions may
 * share a folder and names are mutable, so there is nothing stable to derive an ID from. Every
 * write goes through a temp file and a rename; a corrupt file is ignored rather than failing the
 * list.
 */
export class Sessions {
  private currentSession: StoredSession | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private readonly ready: Promise<void>
  /** Recently opened tracks by hash: switching back and forth does not re-read the blob. */
  private readonly blobs = new Map<string, Track>()

  constructor(
    private readonly dir: string,
    private readonly dataDir: string,
    private readonly pointerFile: string,
    private readonly now: () => number = Date.now,
  ) {
    this.ready = this.init()
  }

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.queue.then(fn)
    this.queue = result.catch(() => null)
    return result
  }

  private file(id: string): string {
    return join(this.dir, `${id}.json`)
  }

  private blob(hash: string): string {
    return join(this.dataDir, `${hash}.json`)
  }

  private async init(): Promise<void> {
    try {
      const pointer: unknown = JSON.parse(await readFile(this.pointerFile, 'utf8'))
      const id = z.strictObject({ id: z.string().regex(uuid) }).safeParse(pointer)
      if (!id.success) return
      this.currentSession = await this.read(id.data.id)
    } catch {
      this.currentSession = null
    }
    void this.collectGarbage()
  }

  private async read(id: string): Promise<StoredSession | null> {
    if (!uuid.test(id)) return null
    try {
      return storedSchema.parse(JSON.parse(await readFile(this.file(id), 'utf8')))
    } catch {
      return null
    }
  }

  private async write(session: StoredSession): Promise<void> {
    await mkdir(this.dir, { recursive: true })
    const file = this.file(session.id)
    const tmp = `${file}.tmp`
    await writeFile(tmp, `${JSON.stringify(session)}\n`)
    await rename(tmp, file)
  }

  private async pointAt(id: string | null): Promise<void> {
    await mkdir(this.dir, { recursive: true })
    await writeFile(this.pointerFile, `${JSON.stringify({ id })}\n`)
  }

  /** Writes the blob (unless it is already there) and returns its hash. */
  private async writeTrack(track: Track): Promise<string> {
    await mkdir(this.dataDir, { recursive: true })
    const json = trackDocument(track)
    const hash = hashTrack(json)
    try {
      await readFile(this.blob(hash))
    } catch {
      const tmp = `${this.blob(hash)}.tmp`
      await writeFile(tmp, json)
      await rename(tmp, this.blob(hash))
    }
    this.remember(hash, track)
    return hash
  }

  private remember(hash: string, track: Track): void {
    this.blobs.delete(hash)
    this.blobs.set(hash, track)
    // A couple of trips' worth of points is all that is needed to make switching instant.
    for (const key of this.blobs.keys()) {
      if (this.blobs.size <= 4) break
      this.blobs.delete(key)
    }
  }

  /** The session's track, read from its blob and checked against the recorded hash. */
  async track(session: StoredSession): Promise<Track | null> {
    if (session.track === null) return null
    const { hash } = session.track
    const cached = this.blobs.get(hash)
    if (cached) return cached
    try {
      const json = await readFile(this.blob(hash), 'utf8')
      if (hashTrack(json) !== hash) return null
      const track = trackSchema.parse(JSON.parse(json)) as Track
      this.remember(hash, track)
      return track
    } catch {
      return null
    }
  }

  /** The session the app is working in, if any. */
  async current(): Promise<StoredSession | null> {
    await this.ready
    return this.currentSession
  }

  async list(): Promise<SessionSummary[]> {
    await this.ready
    let names: string[]
    try {
      names = await readdir(this.dir)
    } catch {
      return []
    }
    const out: SessionSummary[] = []
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const session = await this.read(name.slice(0, -5))
      if (session) out.push(summary(session))
    }
    // The untitled session sorts with the rest by its last change.
    return out.sort((a, b) => b.updatedAt - a.updatedAt)
  }

  /** Drops track blobs no session points at any more. */
  async collectGarbage(): Promise<void> {
    let names: string[]
    try {
      names = await readdir(this.dir)
    } catch {
      return
    }
    const referenced = new Set<string>()
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const session = await this.read(name.slice(0, -5))
      if (session?.track) referenced.add(session.track.hash)
    }
    let blobs: string[]
    try {
      blobs = await readdir(this.dataDir)
    } catch {
      return
    }
    for (const name of blobs) {
      const hash = name.endsWith('.json') ? name.slice(0, -5) : ''
      if (!sha256Pattern.test(hash) || referenced.has(hash)) continue
      await rm(this.blob(hash), { force: true })
    }
  }

  /** Makes `id` the current session; null when the file is gone or unreadable. */
  async open(id: string): Promise<StoredSession | null> {
    return this.run(async () => {
      const session = await this.read(id)
      if (!session) return null
      this.currentSession = session
      await this.pointAt(id)
      return session
    })
  }

  /** Starts an untitled session, discarding the untitled one it replaces. */
  async create(folder: string | null): Promise<StoredSession> {
    return this.run(async () => {
      const previous = this.currentSession
      const now = this.now()
      const session: StoredSession = {
        version: 1,
        id: randomUUID(),
        name: null,
        createdAt: now,
        updatedAt: now,
        folder,
        track: null,
        inputs: emptySessionInputs(),
        writes: [],
      }
      await this.write(session)
      this.currentSession = session
      await this.pointAt(session.id)
      if (previous && previous.name === null && previous.id !== session.id) {
        await rm(this.file(previous.id), { force: true })
      }
      return session
    })
  }

  /** Drops an untitled session and its file; the pointer follows the next created session. */
  async discard(id: string): Promise<void> {
    await this.run(async () => {
      if (this.currentSession?.id !== id || this.currentSession.name !== null) return
      await rm(this.file(id), { force: true })
      this.currentSession = null
      await this.pointAt(null)
    })
  }

  /**
   * Removes a saved session for good. Only the current one may go: the caller is working in it and
   * resets to a fresh session, so there is never a pointer at a file that no longer exists.
   */
  async delete(id: string): Promise<boolean> {
    return this.run(async () => {
      if (this.currentSession?.id !== id) return false
      await rm(this.file(id), { force: true })
      this.currentSession = null
      await this.pointAt(null)
      return true
    })
  }

  async name(id: string, name: string): Promise<StoredSession | null> {
    return this.update(id, (session) => {
      session.name = name.trim()
    })
  }

  async setFolder(id: string, folder: string | null): Promise<StoredSession | null> {
    return this.update(id, (session) => {
      session.folder = folder
    })
  }

  async setTrack(id: string, track: Track | null): Promise<StoredSession | null> {
    const stored =
      track === null ? null : { hash: await this.writeTrack(track), summary: summarizeTrack(track) }
    return this.update(id, (session) => {
      session.track = stored
    })
  }

  async saveInputs(id: string, inputs: SessionInputs): Promise<StoredSession | null> {
    return this.update(id, (session) => {
      session.inputs = inputs
    })
  }

  /**
   * Records a finished write. The journal itself stays app-wide: a session only remembers which
   * writes it made, so its backups can be found even after switching sessions.
   */
  async addWrite(id: string, write: SessionWrite): Promise<StoredSession | null> {
    return this.update(id, (session) => {
      if (!session.writes.some((w) => w.id === write.id)) session.writes.push(write)
    })
  }

  private async update(
    id: string,
    change: (session: StoredSession) => void,
  ): Promise<StoredSession | null> {
    return this.run(async () => {
      const current = this.currentSession
      if (!current || current.id !== id) return null
      const next: StoredSession = {
        ...current,
        inputs: { ...current.inputs },
        writes: [...current.writes],
      }
      next.updatedAt = this.now()
      change(next)
      await this.write(next)
      this.currentSession = next
      return next
    })
  }
}
