import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { effectivePhoto } from '@shared/effective'
import type {
  CameraMenuAction,
  DawarichState,
  FileMenuState,
  IpcEventName,
  IpcEvents,
  IpcOutput,
  UpdateState,
} from '@shared/ipc'
import type { CameraSummary, LibrarySnapshot } from '@shared/library'
import type { SessionState } from '@shared/session'
import type { MapSource, SettingsView } from '@shared/settings'
import { summarizeTrack, type Track } from '@shared/track/types'
import { reportCsv, type WriteReport } from '@shared/write'
import type { ExifTool } from 'exiftool-vendored'
import { Recovery } from './backups'
import type { CameraNames } from './cameras-store'
import type { Handlers } from './ipc'
import { Journals } from './journal'
import type { Library } from './library/library'
import { readMetadata } from './library/metadata'
import type { PreviewContext, PreviewEngine } from './preview'
import type { Secrets } from './secrets'
import type { Sessions, StoredSession } from './sessions'
import { sessionSummary } from './sessions'
import type { SettingsStore } from './settings'
import type { ThumbnailCache } from './thumbs'
import { bridgeTrack } from './track/bridge'
import { DawarichError, fetchDawarichTrack, parseDawarichUrl, testDawarich } from './track/dawarich'
import { parseGpx } from './track/gpx'
import { trackZones } from './track/zones'
import { Writer } from './write'

export interface HandlerDeps {
  et: ExifTool
  library: Library
  thumbs: ThumbnailCache
  cameraNames: CameraNames
  appInfo: () => Promise<IpcOutput<'getAppInfo'>>
  updates: { state: () => UpdateState; install: () => void }
  settings: SettingsStore
  secrets: Secrets
  preview: PreviewEngine
  /** The loaded track, kept in main for the preview and writes. */
  tracks: { current: Track | null }
  /** Main's own pickers: the only way a path enters the app. */
  chooseFolder: () => Promise<string | null>
  chooseGpxFile: () => Promise<string | null>
  choosePmtilesFile: () => Promise<string | null>
  chooseReportFile: () => Promise<string | null>
  /** The camera row's native context menu (serial heading, rename, copy). */
  showCameraMenu: (camera: CameraSummary) => Promise<CameraMenuAction | null>
  /** Where write journals live (`userData/journal`). */
  journalDir: string
  /** The trips the app remembers: folder, track, inputs, writes. */
  sessions: Sessions
  /** Keeps the File menu's items in step with what the window can offer. */
  setMenuState: (state: FileMenuState) => void
  send: <E extends IpcEventName>(event: E, payload: IpcEvents[E]) => void
}

export function createHandlers(deps: HandlerDeps): Handlers {
  const { library, settings, secrets, tracks } = deps
  const zoneCache = new WeakMap<Track, Promise<(string | null)[]>>()
  const journals = new Journals(deps.journalDir)
  const sessions = deps.sessions
  const recovery = new Recovery(deps.et, journals)
  // Writes, restores and cleanups touch the same files and journals: one at a time.
  let disk: Promise<unknown> = Promise.resolve()
  const onDisk = <T>(fn: () => Promise<T>): Promise<T> => {
    const result = disk.then(fn)
    disk = result.catch(() => null)
    return result
  }
  let lastReport: WriteReport | null = null

  /** What the preview (and a write) sees now: photos as a write would, track and options. */
  const previewContext = (): PreviewContext | null => {
    const track = tracks.current
    const photos = library.all()
    if (!track || track.points.length === 0 || photos.length === 0) return null
    const { matching, writing } = settings.get()
    const { geoMaxIntSecs, geoMaxExtSecs, bridge } = matching
    return {
      loadId: library.loadId,
      photos: photos.map((p) => effectivePhoto(p.summary, writing.rawTarget)),
      track,
      options: {
        limits: { geoMaxIntSecs, geoMaxExtSecs },
        bridge,
        overwriteGps: writing.overwriteGps,
        rawTarget: writing.rawTarget,
      },
    }
  }

  const writer = new Writer({
    et: deps.et,
    preview: deps.preview,
    journals,
    resolve: (id) => library.resolve(id),
    context: previewContext,
    writing: () => settings.get().writing,
    onProgress: (p) => deps.send('writeProgress', p),
  })

  const dawarichState = async (): Promise<DawarichState> => ({
    url: settings.get().dawarichUrl,
    hasKey: await secrets.hasKey(),
    secureStorage: secrets.available(),
  })

  /** Puts a stored session back: its track in main, its folder in the library. */
  const sessionState = async (session: StoredSession): Promise<SessionState> => {
    // Read the points only now: the session file itself carries the hash and the summary.
    const storedTrack = await sessions.track(session)
    tracks.current = storedTrack
    let snapshot: LibrarySnapshot | null = null
    if (session.folder !== null && session.folder === library.folder) snapshot = library.snapshot()
    if (snapshot === null && session.folder !== null) {
      try {
        snapshot = await library.load(session.folder, (progress) =>
          deps.send('libraryProgress', progress),
        )
      } catch {
        // A folder that moved or was deleted: the session keeps the photos it can't read yet.
        library.clear()
      }
    }
    if (session.folder === null) library.clear()
    return {
      summary: sessionSummary(session),
      library: snapshot,
      track: storedTrack === null ? null : summarizeTrack(storedTrack),
      inputs: session.inputs,
    }
  }

  /** The session a track change belongs to; chatty callers keep the one on disk. */
  const withSession = async (change: (id: string) => Promise<unknown>): Promise<void> => {
    const current = await sessions.current()
    if (current) await change(current.id)
  }

  const settingsView = (): SettingsView => {
    const { matching, writing, mapSource } = settings.get()
    return {
      matching,
      writing,
      mapSource:
        mapSource.kind === 'pmtiles'
          ? { kind: 'pmtiles', name: basename(mapSource.path) }
          : mapSource,
    }
  }

  const keyOrStored = async (key: string | undefined): Promise<string> => {
    const resolved = key?.trim() || (await secrets.getKey())
    if (resolved) return resolved
    if (await secrets.hasKey()) {
      const hint = secrets.available()
        ? 'Enter it again, or allow Keychain access when asked'
        : 'This computer offers no secure key storage, so the saved key can’t be read'
      throw new DawarichError(`Couldn’t unlock the saved Dawarich API key. ${hint}`)
    }
    throw new DawarichError('Enter your Dawarich API key')
  }

  return {
    getAppInfo: () => deps.appInfo(),
    setMenu: async (state) => {
      deps.setMenuState(state)
      return null
    },
    getUpdate: async () => deps.updates.state(),
    installUpdate: async () => deps.updates.install(),
    openFolder: async () => {
      const folder = await deps.chooseFolder()
      if (!folder) return null
      const snapshot = await library.load(folder, (progress) =>
        deps.send('libraryProgress', progress),
      )
      if (!snapshot) return null
      const current = await sessions.current()
      // A session is one trip: a different folder starts a new one. A named session stays for
      // coming back to; an untitled one is replaced by the new trip.
      if (current?.folder !== folder) await sessions.create(folder)
      return snapshot
    },
    getThumbnail: async ({ id }) => {
      const photo = library.resolve(id)
      return deps.thumbs.get(photo.file.path, photo.tags.orientation)
    },
    getMetadata: async ({ id }) => readMetadata(deps.et, library.resolve(id).file.path),
    renameCamera: async ({ key, name }) => {
      if (!library.hasCamera(key)) throw new Error('Unknown camera')
      await deps.cameraNames.set(key, name)
      return library.cameraList()
    },
    cameraMenu: async ({ key }) => {
      const camera = library.cameraList().find((c) => c.key === key)
      if (!camera) throw new Error('Unknown camera')
      return deps.showCameraMenu(camera)
    },
    getTrackState: async () => ({
      track: tracks.current ? summarizeTrack(tracks.current) : null,
      dawarich: await dawarichState(),
    }),
    loadGpx: async () => {
      const file = await deps.chooseGpxFile()
      if (!file) return null
      const track = parseGpx(await readFile(file, 'utf8'), basename(file))
      if (track.points.length === 0) throw new Error('This GPX file has no points with a time')
      tracks.current = track
      await withSession((id) => sessions.setTrack(id, track))
      return summarizeTrack(track)
    },
    saveDawarichSettings: async ({ url, key }) => {
      const parsed = parseDawarichUrl(url).href
      if (key?.trim()) await secrets.setKey(key.trim())
      await settings.update({ dawarichUrl: parsed })
      return dawarichState()
    },
    testDawarich: async ({ url, key }) => testDawarich(url, await keyOrStored(key)),
    fetchDawarich: async (range) => {
      const url = settings.get().dawarichUrl
      if (!url) throw new DawarichError('Enter the address of your Dawarich server')
      const track = await fetchDawarichTrack(url, await keyOrStored(undefined), range, (p) =>
        deps.send('trackProgress', p),
      )
      tracks.current = track
      await withSession((id) => sessions.setTrack(id, track))
      return summarizeTrack(track)
    },
    getTrackGeometry: async () => {
      const track = tracks.current
      if (!track) return null
      const { geoMaxIntSecs, bridge } = settings.get().matching
      return {
        points: track.points.map((p): [number, number, number] => [p.t, p.lat, p.lon]),
        intervals: bridgeTrack(track.points, geoMaxIntSecs, bridge).intervals,
        geoMaxIntSecs,
      }
    },
    getTrackZones: async () => {
      const track = tracks.current
      if (!track) return null
      let zones = zoneCache.get(track)
      if (!zones) {
        zones = trackZones(deps.et, track.points)
        zoneCache.set(track, zones)
        zones.catch(() => zoneCache.delete(track))
      }
      return zones
    },
    getSettings: async () => settingsView(),
    saveSettings: async ({ matching, writing, mapSource }) => {
      let source: MapSource
      if (mapSource.kind === 'pmtiles') {
        const current = settings.get().mapSource
        if (current.kind !== 'pmtiles') throw new Error('Choose a PMTiles file first')
        source = current
      } else source = mapSource
      await settings.update({ matching, writing, mapSource: source })
      return settingsView()
    },
    choosePmtiles: async () => {
      const path = await deps.choosePmtilesFile()
      if (!path) return null
      await settings.update({ mapSource: { kind: 'pmtiles', path } })
      return settingsView()
    },
    runPreview: async (input) => {
      const ctx = previewContext()
      return ctx ? deps.preview.run(input, ctx) : null
    },
    writePhotos: ({ generation, writing, ids }) =>
      onDisk(async () => {
        const result = await writer.write(generation, writing, ids)
        if (result.kind !== 'done') return result
        lastReport = result.report
        const writeId = result.report.writeId
        if (writeId) {
          const written = result.report.rows.filter((r) => r.outcome === 'written').length
          await withSession((id) => sessions.addWrite(id, { id: writeId, photos: written }))
        }
        return { ...result, library: await library.reload() }
      }),
    exportReport: async () => {
      if (!lastReport) return false
      const file = await deps.chooseReportFile()
      if (!file) return false
      await writeFile(file, reportCsv(lastReport))
      return true
    },
    reloadFolder: () => library.reload(),
    clearPhotos: async () => {
      library.clear()
      await withSession((id) => sessions.setFolder(id, null))
      return null
    },
    clearTrack: async () => {
      tracks.current = null
      await withSession((id) => sessions.setTrack(id, null))
      // Not the Dawarich state: the saved address stays, and so does its status.
      return null
    },
    getSessions: async () => {
      const current = await sessions.current()
      return {
        current: current === null ? null : sessionSummary(current),
        sessions: await sessions.list(),
      }
    },
    openSession: ({ id }) =>
      onDisk(async () => {
        const current = await sessions.current()
        // An untitled session is not saved anywhere: switching away simply drops it.
        if (current && current.name === null && current.id !== id)
          await sessions.discard(current.id)
        const session = await sessions.open(id)
        if (!session) throw new Error('This session is no longer on disk')
        return sessionState(session)
      }),
    newSession: () =>
      onDisk(async () => {
        const current = await sessions.current()
        if (current?.name === null) await sessions.discard(current.id)
        const session = await sessions.create(null)
        return sessionState(session)
      }),
    deleteSession: ({ id }) =>
      onDisk(async () => {
        if (!(await sessions.delete(id)))
          throw new Error('That session is no longer the current one')
        // The trip's track blob is unreferenced now; drop it with the file.
        await sessions.collectGarbage()
        const current = await sessions.current()
        if (current?.name === null) await sessions.discard(current.id)
        return sessionState(await sessions.create(null))
      }),
    nameSession: async ({ id, name }) => {
      const session = await sessions.name(id, name)
      if (!session) throw new Error('That session is no longer the current one')
      return sessionSummary(session)
    },
    saveSessionInputs: async ({ id, inputs }) => {
      await sessions.saveInputs(id, inputs)
      return null
    },
    // Listing expires and prunes journals, so it queues with the rest.
    listWrites: () => onDisk(() => recovery.list()),
    inspectWrite: ({ writeId }) => recovery.inspect(writeId),
    restoreValues: ({ writeId, confirmInterrupted }) =>
      onDisk(() => recovery.restoreValues(writeId, confirmInterrupted)),
    restoreOriginals: ({ writeId, confirmInterrupted }) =>
      onDisk(() => recovery.restoreOriginals(writeId, confirmInterrupted)),
    cleanupBackups: ({ writeId }) => onDisk(() => recovery.cleanupBackups(writeId)),
    dismissWrite: ({ writeId }) =>
      onDisk(async () => {
        await recovery.dismiss(writeId)
        return null
      }),
  }
}
