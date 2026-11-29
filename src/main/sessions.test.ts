import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Track } from '@shared/track/types'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Sessions } from './sessions'

let dir: string
let sessions: Sessions

const open = (): Sessions =>
  new Sessions(join(dir, 'sessions'), join(dir, 'data'), join(dir, 'current.json'))

const track = (points: { t: number; lat: number; lon: number }[]): Track => ({
  points,
  source: { kind: 'gpx', fileName: 'trip.gpx' },
  dropped: { invalid: 0, duplicate: 0, noTime: 0, anomaly: 0 },
})

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'steck-sessions-'))
  sessions = open()
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('Sessions', () => {
  it('starts an untitled session that is the current one', async () => {
    const session = await sessions.create('/photos/trip')
    expect(session.name).toBeNull()
    expect(session.folder).toBe('/photos/trip')
    expect(await sessions.current()).toMatchObject({ id: session.id })
    const list = await sessions.list()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: session.id, name: null, folderName: 'trip', track: null })
  })

  it('keeps the name across a restart', async () => {
    const session = await sessions.create('/photos/trip')
    await sessions.name(session.id, 'Japan 2026')
    const again = open()
    expect((await again.current())?.name).toBe('Japan 2026')
    expect((await again.list())[0].name).toBe('Japan 2026')
  })

  it('stores a track as a content-addressed blob, not in the session file', async () => {
    const session = await sessions.create('/photos/trip')
    const points = Array.from({ length: 100 }, (_, i) => ({ t: 1_700_000_000 + i, lat: 1, lon: 2 }))
    await sessions.setTrack(session.id, track(points))

    const stored = await sessions.current()
    expect(stored?.track?.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(stored?.track?.summary).toMatchObject({ count: 100, source: { kind: 'gpx' } })

    const sessionFile = await readFile(join(dir, 'sessions', `${session.id}.json`), 'utf8')
    expect(sessionFile).not.toContain('"points"')
    expect(sessionFile).toContain(stored?.track?.hash)

    const blob = await readFile(join(dir, 'data', `${stored?.track?.hash}.json`), 'utf8')
    expect(JSON.parse(blob).points).toHaveLength(100)
    expect(stored).not.toBeNull()
    expect((await sessions.track(stored as NonNullable<typeof stored>))?.points).toHaveLength(100)
  })

  it('reuses the blob for an unchanged track and replaces it otherwise', async () => {
    const session = await sessions.create('/photos/trip')
    await sessions.setTrack(session.id, track([{ t: 1, lat: 1, lon: 1 }]))
    const first = (await sessions.current())?.track?.hash
    await sessions.setTrack(session.id, track([{ t: 1, lat: 1, lon: 1 }]))
    expect((await sessions.current())?.track?.hash).toBe(first)
    await sessions.setTrack(session.id, track([{ t: 2, lat: 1, lon: 1 }]))
    expect((await sessions.current())?.track?.hash).not.toBe(first)
  })

  it('rejects a blob whose bytes no longer match the recorded hash', async () => {
    const session = await sessions.create('/photos/trip')
    await sessions.setTrack(session.id, track([{ t: 1, lat: 1, lon: 1 }]))
    const stored = await sessions.current()
    await writeFile(join(dir, 'data', `${stored?.track?.hash}.json`), '{"points":[]}')
    const reopened = open()
    const current = await reopened.current()
    expect(current).not.toBeNull()
    expect(await reopened.track(current as NonNullable<typeof current>)).toBeNull()
  })

  it('deletes blobs no session references any more', async () => {
    const session = await sessions.create('/photos/trip')
    await sessions.setTrack(session.id, track([{ t: 1, lat: 1, lon: 1 }]))
    const first = (await sessions.current())?.track?.hash
    await sessions.setTrack(session.id, track([{ t: 2, lat: 1, lon: 1 }]))
    const current = (await sessions.current())?.track?.hash
    await sessions.collectGarbage()
    expect((await readdir(join(dir, 'data'))).sort()).toEqual([`${current}.json`])
    expect(current).not.toBe(first)
  })

  it('saves inputs and recorded writes', async () => {
    const session = await sessions.create('/photos/trip')
    const writeId = '0b0c1d2e-3f40-4152-8637-48495a6b7c8d'
    const inputs = {
      timeSettings: {},
      manual: { p0123456789abcdef01234567: { lat: 1.5, lon: 2.5, ele: null } },
      cameraFilter: 'unknown',
      statusFilter: 'placed' as const,
    }
    await sessions.saveInputs(session.id, inputs)
    await sessions.addWrite(session.id, { id: writeId, photos: 3 })
    await sessions.addWrite(session.id, { id: writeId, photos: 3 })
    const again = open()
    const stored = await again.current()
    expect(stored?.inputs).toEqual(inputs)
    expect(stored?.writes).toEqual([{ id: writeId, photos: 3 }])
  })

  it('replaces an untitled session and keeps named ones', async () => {
    const first = await sessions.create('/photos/a')
    const second = await sessions.create('/photos/b')
    expect((await sessions.list()).map((s) => s.folderName).sort()).toEqual(['b'])
    expect(second.id).not.toBe(first.id)

    await sessions.name(second.id, 'B trip')
    await sessions.create('/photos/c')
    expect((await sessions.list()).map((s) => s.folderName).sort()).toEqual(['b', 'c'])
  })

  it('deletes the current session and leaves no pointer behind', async () => {
    const session = await sessions.create('/photos/a')
    await sessions.name(session.id, 'Trip')
    expect(await sessions.delete(session.id)).toBe(true)
    expect(await sessions.current()).toBeNull()
    expect(await sessions.list()).toEqual([])
    expect(await readdir(join(dir, 'sessions'))).toEqual([])
    expect(await open().current()).toBeNull()

    const other = await sessions.create('/photos/b')
    expect(await sessions.delete(other.id)).toBe(true)
  })

  it('refuses to delete a session that is not the current one', async () => {
    const first = await sessions.create('/photos/a')
    await sessions.name(first.id, 'First')
    await sessions.create('/photos/b')
    expect(await sessions.delete(first.id)).toBe(false)
    expect((await sessions.list()).map((s) => s.name)).toContain('First')
  })

  it('discards only an untitled current session', async () => {
    const named = await sessions.create('/photos/a')
    await sessions.name(named.id, 'Trip')
    await sessions.discard(named.id)
    expect(await sessions.current()).not.toBeNull()
    await sessions.create('/photos/b')
    const untitled = await sessions.current()
    expect(untitled).not.toBeNull()
    await sessions.discard((untitled as NonNullable<typeof untitled>).id)
    expect(await sessions.current()).toBeNull()
  })
})
