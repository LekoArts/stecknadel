import { CameraList } from '@renderer/components/CameraList'
import { CameraTimePanel, type TimeOrigin } from '@renderer/components/CameraTimePanel'
import { MapPanel } from '@renderer/components/MapPanel'
import { MetadataPanel } from '@renderer/components/MetadataPanel'
import { OpenSessionButton } from '@renderer/components/OpenSessionButton'
import { PanelToggles } from '@renderer/components/PanelToggles'
import { PhotoGrid, TILE_WIDTHS } from '@renderer/components/PhotoGrid'
import { PhotoList } from '@renderer/components/PhotoList'
import { PhotosToolbar, type PhotoView } from '@renderer/components/PhotosToolbar'
import { RecoveryMenu } from '@renderer/components/RecoveryMenu'
import { SaveSessionDialog } from '@renderer/components/SaveSessionDialog'
import { SessionPicker } from '@renderer/components/SessionPicker'
import { SettingsDialog } from '@renderer/components/SettingsDialog'
import { TrackDialog } from '@renderer/components/TrackDialog'
import { TrackPanel } from '@renderer/components/TrackPanel'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog'
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@renderer/components/ui/resizable'
import { WriteDialog } from '@renderer/components/WriteDialog'
import {
  allRecorded,
  cameraTimeLabels,
  EMPTY_CAMERA_STATS,
  cameraStats as statsByCamera,
} from '@renderer/lib/cameraStats'
import { ipcErrorMessage } from '@renderer/lib/ipc-error'
import { PANEL_DEFAULT, PANEL_MIN, usePanels } from '@renderer/lib/panels'
import {
  inGroup,
  type Sort,
  STATUS_GROUPS,
  type StatusGroup,
  sortPhotos,
} from '@renderer/lib/photoFilter'
import { usePreview } from '@renderer/lib/preview'
import { EMPTY_SELECTION, only, type Selection } from '@renderer/lib/selection'
import { clearThumbnailCache } from '@renderer/lib/thumbnails'
import { localZone } from '@renderer/lib/time'
import { writeScopes } from '@renderer/lib/writeScopes'
import { effectivePhoto } from '@shared/effective'
import type { DawarichState, MenuCommand } from '@shared/ipc'
import type { LibraryProgress, LibrarySnapshot, PhotoSummary } from '@shared/library'
import { PLACED_KINDS, STATUS_LABELS } from '@shared/match/status'
import type { Position, TrackGeometry } from '@shared/preview'
import type { SessionInputs, SessionState, SessionSummary } from '@shared/session'
import type { SettingsView } from '@shared/settings'
import { applyOffsetCandidate } from '@shared/time/applyOffset'
import {
  type CameraTimeSettings,
  copyZones,
  defaultCameraSettings,
} from '@shared/time/cameraSettings'
import { detectCameraSettings } from '@shared/time/detectZones'
import { instantSeconds } from '@shared/time/exifDate'
import type { OffsetCandidate } from '@shared/time/offsetFinder'
import { type PhotoUtc, photoUtc } from '@shared/time/toUtc'
import {
  defaultFetchRange,
  type FetchRange,
  isOutsideFetchedRange,
  rangeCovering,
} from '@shared/track/range'
import type { TrackSummary } from '@shared/track/types'
import type { JournalView } from '@shared/write'
import { FolderOpen, Plus, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'
import { useDefaultLayout } from 'react-resizable-panels'
import { UpdateNotice } from './components/UpdateNotice'

/** The map and its overlays need this much room; it never collapses, so the panel toggles stay reachable. */
const CENTER_MIN_WIDTH = 360
const MAP_MIN_HEIGHT = 200
type PendingSession = { open: string | null } | { photos: true }

const VIEW_KEY = 'stecknadel.photoView.v1'
const TILE_KEY = 'stecknadel.tileWidth.v1'

/** The three loads the app needs before it can show anything; each can be retried alone. */
type LoadSource = 'track' | 'geometry' | 'zones' | 'settings'
type RetryCounts = Record<LoadSource, number>

const NO_RETRIES: RetryCounts = { track: 0, geometry: 0, zones: 0, settings: 0 }

type Load =
  | { status: 'idle' }
  | { status: 'loading'; progress: LibraryProgress | null }
  | { status: 'error'; message: string }

export default function App(): React.JSX.Element {
  const [library, setLibrary] = useState<LibrarySnapshot | null>(null)
  const [load, setLoad] = useState<Load>({ status: 'idle' })
  const [cameraFilter, setCameraFilter] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<StatusGroup | null>(null)
  const [tileWidth, setTileWidth] = useState(() => {
    const saved = Number(localStorage.getItem(TILE_KEY))
    return saved >= TILE_WIDTHS.min && saved <= TILE_WIDTHS.max ? saved : TILE_WIDTHS.default
  })
  const [view, setView] = useState<PhotoView>(() =>
    localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid',
  )
  const [sort, setSort] = useState<Sort | null>(null)
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION)
  const selectedId = selection.primary
  const [writeOpen, setWriteOpen] = useState(false)
  const [track, setTrack] = useState<TrackSummary | null>(null)
  const [dawarich, setDawarich] = useState<DawarichState | null>(null)
  // Session only: across trips just the camera's name is remembered (user decision 4).
  const [timeSettings, setTimeSettings] = useState<Record<string, CameraTimeSettings>>({})

  const [manual, setManual] = useState<Record<string, Position>>({})
  const [geometry, setGeometry] = useState<TrackGeometry | null>(null)
  /** The zone at each track point, for detecting camera zones; null until looked up. */
  const [trackZones, setTrackZones] = useState<(string | null)[] | null>(null)
  const [settings, setSettings] = useState<SettingsView | null>(null)
  const [mapRevision, setMapRevision] = useState(0)
  const [writes, setWrites] = useState<JournalView[]>([])
  /** The trip being worked on, and every trip the app remembers. */
  const [session, setSession] = useState<SessionSummary | null>(null)
  const [sessions, setSessions] = useState<SessionSummary[]>([])
  /** What the save dialog runs after it closes: another session, a new one, or another folder. */
  const [pendingSession, setPendingSession] = useState<PendingSession | null>(null)
  const [namingSession, setNamingSession] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  /** Opens the track dialog: the outside-range banner's range, or the picker's plain request. */
  const [trackRequest, setTrackRequest] = useState<{ range?: FetchRange } | null>(null)
  /** Failed loads, by resource: shown on the map and retried from there. */
  const [loadErrors, setLoadErrors] = useState<Partial<Record<LoadSource, string>>>({})
  const [retries, setRetries] = useState<RetryCounts>(NO_RETRIES)
  /** Resources whose retry is in flight: the button stays put, disabled, until they settle. */
  const [retrying, setRetrying] = useState<LoadSource[]>([])
  const settingsKey = settings ? JSON.stringify([settings.matching, settings.writing]) : null
  const matchingKey = settings ? JSON.stringify(settings.matching) : null
  const defaultSettings = useMemo(() => defaultCameraSettings(localZone()), [])
  // Renaming a camera replaces the library wrapper but not its photos: derive from the array so a
  // rename doesn't rerun zone detection, UTC conversion and the preview.
  const rawTarget = settings?.writing.rawTarget ?? 'in-file'
  // As a write sees them: in sidecar mode a RAW's GPS and offset include its sidecar's.
  const libraryPhotos = useMemo(
    () => library?.photos.map((p) => effectivePhoto(p, rawTarget)) ?? null,
    [library?.photos, rawTarget],
  )
  // Settings from the track for each camera the user hasn't set: the clock showed local time.
  const detected = useMemo(() => {
    const out = new Map<string, CameraTimeSettings>()
    if (
      !libraryPhotos ||
      !geometry ||
      !trackZones ||
      trackZones.length !== geometry.points.length
    ) {
      return out
    }
    const zoned = { points: geometry.points, zones: trackZones }
    const byCamera = Map.groupBy(libraryPhotos, (p) => p.cameraKey)
    for (const [key, photos] of byCamera) {
      const found = detectCameraSettings(photos, zoned, true)
      if (found) out.set(key, found)
    }
    return out
  }, [libraryPhotos, geometry, trackZones])
  const tripZones = useMemo(
    () => [...new Set(trackZones?.filter((z): z is string => z !== null))],
    [trackZones],
  )
  // Every camera's settings, defaults included: what the preview (and later the write) uses.
  const cameraSettings = useMemo(() => {
    const keys = new Set(detected.keys())
    for (const p of libraryPhotos ?? []) keys.add(p.cameraKey)
    for (const key of Object.keys(timeSettings)) keys.add(key)
    const out: Record<string, CameraTimeSettings> = {}
    for (const key of keys) out[key] = timeSettings[key] ?? detected.get(key) ?? defaultSettings
    return out
  }, [libraryPhotos, timeSettings, detected, defaultSettings])
  const settle = (source: LoadSource, error: string | null): void => {
    setLoadErrors((current) => {
      if (error === null) {
        if (!(source in current)) return current
        const next = { ...current }
        delete next[source]
        return next
      }
      return { ...current, [source]: error }
    })
    setRetrying((current) =>
      current.includes(source) ? current.filter((s) => s !== source) : current,
    )
  }
  const retryFailed = (): void => {
    const failed = Object.keys(loadErrors) as LoadSource[]
    setRetrying(failed)
    setRetries((current) => {
      const next = { ...current }
      for (const source of failed) next[source] += 1
      return next
    })
  }
  const loadError = Object.values(loadErrors)[0] ?? null
  const originOf = (key: string): TimeOrigin =>
    timeSettings[key] ? 'user' : detected.has(key) ? 'track' : 'default'
  const preview = usePreview(libraryPhotos, track, cameraSettings, manual, settingsKey)

  const sessionInputs = useMemo<SessionInputs>(
    () => ({ timeSettings, manual, cameraFilter, statusFilter }),
    [timeSettings, manual, cameraFilter, statusFilter],
  )
  // Autosave: only the name is ever explicit.
  useEffect(() => {
    const id = session?.id
    if (!id) return
    const timer = setTimeout(() => {
      window.stecknadel.saveSessionInputs({ id, inputs: sessionInputs }).catch(() => {})
    }, 400)
    return () => clearTimeout(timer)
  }, [session?.id, sessionInputs])

  // Bridged stays depend on the matching settings too.
  // biome-ignore lint/correctness/useExhaustiveDependencies: matchingKey and retries are triggers
  useEffect(() => {
    // Never leave the previous track's geometry on the map while the new one loads.
    setGeometry(null)
    if (!track) return
    let current = true
    window.stecknadel.getTrackGeometry().then(
      (g) => {
        if (!current) return
        setGeometry(g)
        settle('geometry', null)
      },
      (error) => {
        if (current) settle('geometry', ipcErrorMessage(error))
      },
    )
    return () => {
      current = false
    }
  }, [track, matchingKey, retries.track, retries.geometry])

  // biome-ignore lint/correctness/useExhaustiveDependencies: retries are triggers
  useEffect(() => {
    setTrackZones(null)
    if (!track) return
    let current = true
    window.stecknadel.getTrackZones().then(
      (zones) => {
        if (!current) return
        setTrackZones(zones)
        settle('zones', null)
      },
      (error) => {
        if (current) settle('zones', ipcErrorMessage(error))
      },
    )
    return () => {
      current = false
    }
  }, [track, retries.track, retries.zones])

  // biome-ignore lint/correctness/useExhaustiveDependencies: retries are triggers
  useEffect(() => {
    let current = true
    const start = async (): Promise<void> => {
      const [trackState, list] = await Promise.all([
        window.stecknadel.getTrackState(),
        window.stecknadel.getSessions(),
      ])
      if (!current) return
      setDawarich(trackState.dawarich)
      setTrack(trackState.track)
      setSession(list.current)
      setSessions(list.sessions)
      // Come back to the trip that was open last time, folder and inputs included.
      if (list.current) {
        const state = await window.stecknadel.openSession({ id: list.current.id })
        if (!current) return
        applySession(state)
      }
      settle('track', null)
    }
    start().catch((error) => {
      if (current) settle('track', ipcErrorMessage(error))
    })
    return () => {
      current = false
    }
  }, [retries.track])

  // biome-ignore lint/correctness/useExhaustiveDependencies: retries are triggers
  useEffect(() => {
    let current = true
    window.stecknadel.getSettings().then(
      (next) => {
        if (!current) return
        setSettings(next)
        settle('settings', null)
      },
      (error) => {
        if (current) settle('settings', ipcErrorMessage(error))
      },
    )
    return () => {
      current = false
    }
  }, [retries.settings])

  useEffect(
    () =>
      window.stecknadel.on('libraryProgress', (progress) =>
        setLoad((current) =>
          current.status === 'loading' ? { status: 'loading', progress } : current,
        ),
      ),
    [],
  )

  const openFolder = async (): Promise<void> => {
    // The map overlay and the toolbar button both land here; one dialog at a time.
    if (load.status === 'loading') return
    setLoad({ status: 'loading', progress: null })
    const before = session?.id ?? null
    try {
      const snapshot = await window.stecknadel.openFolder()
      if (snapshot) {
        clearThumbnailCache()
        setLibrary(snapshot)
        setSelection(EMPTY_SELECTION)
        const list = await refreshSessions()
        // Another trip started: its own inputs begin empty.
        if ((list.current?.id ?? null) !== before) {
          setTimeSettings({})
          setManual({})
          setCameraFilter(null)
          setStatusFilter(null)
        }
      }
      setLoad({ status: 'idle' })
    } catch (error) {
      setLoad({ status: 'error', message: ipcErrorMessage(error) })
    }
  }

  const refreshWrites = (): void => {
    window.stecknadel.listWrites().then(setWrites, () => setWrites([]))
    window.stecknadel.getSessions().then(
      ({ current, sessions }) => {
        setSession(current)
        setSessions(sessions)
      },
      () => {},
    )
  }
  useEffect(refreshWrites, [])

  /** The files changed on disk (a write or a restore): show what they now say. */
  /** After a write or restore: the files changed. A placement is done once written; one for a photo outside the write, or that failed, stays to write later. */
  const showWritten = (
    snapshot: LibrarySnapshot | null | undefined,
    written: readonly string[] = [],
  ): void => {
    refreshWrites()
    if (!snapshot) return
    clearThumbnailCache()
    setLibrary(snapshot)
    if (written.length > 0) {
      setManual((current) => {
        const next = { ...current }
        for (const id of written) delete next[id]
        return next
      })
    }
  }

  const reloadAfterRestore = (): void => {
    refreshWrites()
    window.stecknadel.reloadFolder().then(showWritten, () => {})
  }

  /** Puts a session's saved state back in the window. */
  const applySession = (state: SessionState): void => {
    clearThumbnailCache()
    setSession(state.summary)
    setLibrary(state.library)
    setTrack(state.track)
    setTimeSettings(state.inputs.timeSettings)
    setManual(state.inputs.manual)
    setCameraFilter(state.inputs.cameraFilter)
    setStatusFilter(state.inputs.statusFilter)
    setSelection(EMPTY_SELECTION)
  }

  const refreshSessions = async (): Promise<{
    current: SessionSummary | null
    sessions: SessionSummary[]
  }> => {
    const list = await window.stecknadel.getSessions()
    setSession(list.current)
    setSessions(list.sessions)
    return list
  }

  const startNewSession = async (): Promise<void> => {
    applySession(await window.stecknadel.newSession())
    await refreshSessions()
  }

  const openSessionById = async (id: string): Promise<void> => {
    applySession(await window.stecknadel.openSession({ id }))
    await refreshSessions()
  }

  /**
   * The session picker and the new-session button. An untitled session with a folder or a track
   * holds work that only this window knows: ask about it first. An empty one is replaced freely.
   */
  const requestSession = (open: string | null): void => {
    if (open !== null && open === session?.id) return
    const unsaved =
      session?.name === null && (session.folderName !== null || session.track !== null)
    if (unsaved) setPendingSession({ open })
    else if (open !== null) void openSessionById(open)
    else void startNewSession()
  }

  /** "Change photos…" leaves this trip too, so an untitled session asks first. */
  const requestChangePhotos = (): void => {
    if (session?.name === null && (session.folderName !== null || session.track !== null))
      setPendingSession({ photos: true })
    else void openFolder()
  }

  // The File menu names actions; the dialogs that run them live here.
  const onMenu = useEffectEvent((command: MenuCommand) => {
    if (command === 'new-session') requestSession(null)
    else if (command === 'open-folder') void openFolder()
    else if (command === 'change-track') setTrackRequest({})
    else setWriteOpen(true)
  })
  useEffect(() => window.stecknadel.on('menu', (command) => onMenu(command)), [])

  const finishPending = async (pending: PendingSession): Promise<void> => {
    setPendingSession(null)
    if ('photos' in pending) await openFolder()
    else if (pending.open !== null) await openSessionById(pending.open)
    else await startNewSession()
  }

  const renameCamera = async (key: string, name: string): Promise<void> => {
    const cameras = await window.stecknadel.renameCamera({ key, name })
    setLibrary((current) => (current ? { ...current, cameras } : current))
  }

  const cameraNames = useMemo(
    () => new Map(library?.cameras.map((c) => [c.key, c.name]) ?? []),
    [library],
  )
  const cameraPhotos = useMemo(
    () => libraryPhotos?.filter((p) => cameraFilter === null || p.cameraKey === cameraFilter) ?? [],
    [libraryPhotos, cameraFilter],
  )
  const cameraScope = useMemo(
    () => (cameraFilter === null ? null : new Set(cameraPhotos.map((p) => p.id))),
    [cameraFilter, cameraPhotos],
  )
  const selected = useMemo(
    () => libraryPhotos?.find((p) => p.id === selectedId) ?? null,
    [libraryPhotos, selectedId],
  )
  const fetchRange = useMemo(
    () => (libraryPhotos ? defaultFetchRange(libraryPhotos.map((p) => p.captureTime)) : null),
    [libraryPhotos],
  )
  const settingsFor = (key: string): CameraTimeSettings => cameraSettings[key] ?? defaultSettings

  const utcs = useMemo(() => {
    const map = new Map<string, PhotoUtc>()
    for (const p of libraryPhotos ?? []) {
      map.set(p.id, photoUtc(p, cameraSettings[p.cameraKey] ?? defaultSettings))
    }
    return map
  }, [libraryPhotos, cameraSettings, defaultSettings])

  const cameraStats = useMemo(() => statsByCamera(libraryPhotos ?? [], utcs), [libraryPhotos, utcs])

  const timeLabels = useMemo(
    () => cameraTimeLabels(library?.cameras ?? [], cameraSettings, cameraStats),
    [library, cameraSettings, cameraStats],
  )

  // Photos whose UTC the fetched Dawarich range can't judge (user decision: never before/after).
  const outside = useMemo(() => {
    if (track?.source.kind !== 'dawarich') return []
    const range = { start: track.source.start, end: track.source.end }
    const out: number[] = []
    for (const time of utcs.values()) {
      if (!time.utc) continue
      const t = instantSeconds(time.utc)
      if (isOutsideFetchedRange(t, range)) out.push(t)
    }
    return out
  }, [track, utcs])

  const statuses = useMemo(
    () => new Map(preview.snapshot?.results.map((r) => [r.id, r.status]) ?? []),
    [preview.snapshot],
  )
  const groupCounts = useMemo(() => {
    if (!preview.snapshot) return null
    const counts: Record<StatusGroup, number> = { attention: 0, placed: 0, 'has-gps': 0 }
    for (const p of cameraPhotos) {
      for (const g of STATUS_GROUPS) {
        if (inGroup(g, statuses.get(p.id), utcs.get(p.id))) counts[g]++
      }
    }
    return counts
  }, [preview.snapshot, cameraPhotos, statuses, utcs])
  // Without a preview there are no statuses to filter by.
  const activeStatusFilter = groupCounts ? statusFilter : null
  const savedSessions = sessions.filter((entry) => entry.name !== null)
  const shownPhotos = useMemo(() => {
    const filtered =
      activeStatusFilter === null
        ? cameraPhotos
        : cameraPhotos.filter((p) =>
            inGroup(activeStatusFilter, statuses.get(p.id), utcs.get(p.id)),
          )
    return view === 'list'
      ? sortPhotos(filtered, sort, {
          cameraNames,
          utcs,
          statuses,
          statusLabel: (s) => STATUS_LABELS[s.kind],
        })
      : filtered
  }, [cameraPhotos, activeStatusFilter, statuses, utcs, view, sort, cameraNames])

  const canWrite = useCallback(
    (id: string) => {
      const kind = statuses.get(id)?.kind
      return kind !== undefined && PLACED_KINDS.has(kind)
    },
    [statuses],
  )
  const countWritable = useCallback(
    (ids: readonly string[]) => ids.filter(canWrite).length,
    [canWrite],
  )
  const filtered = cameraFilter !== null || activeStatusFilter !== null
  const scopes = useMemo(() => {
    const primary = selected && library && library.cameras.length > 1 ? selected : null
    return writeScopes({
      selected: [...selection.ids],
      view: filtered ? shownPhotos.map((p) => p.id) : null,
      camera: primary
        ? {
            name: cameraNames.get(primary.cameraKey) ?? '',
            ids: (libraryPhotos ?? [])
              .filter((p) => p.cameraKey === primary.cameraKey)
              .map((p) => p.id),
          }
        : null,
      all: libraryPhotos?.map((p) => p.id) ?? [],
      canWrite,
    })
  }, [selection, selected, library, filtered, shownPhotos, cameraNames, libraryPhotos, canWrite])

  // A menu item is only enabled when its dialog could do something.
  const writableNow =
    settings !== null &&
    library !== null &&
    preview.snapshot !== null &&
    !preview.running &&
    scopes.some((scope) => scope.writable.length > 0)
  useEffect(() => {
    window.stecknadel
      .setMenu({
        canNewSession: session !== null,
        canOpenFolder: true,
        canChangeTrack: library !== null,
        canWrite: writableNow,
      })
      .catch(() => {})
  }, [session, library, writableNow])

  /** Selecting from the map: filters that would hide the photo get out of the way. */
  const selectFromMap = (id: string | null): void => {
    const photo = id ? libraryPhotos?.find((p) => p.id === id) : undefined
    if (photo && cameraFilter !== null && photo.cameraKey !== cameraFilter) setCameraFilter(null)
    if (
      photo &&
      activeStatusFilter &&
      !inGroup(activeStatusFilter, statuses.get(photo.id), utcs.get(photo.id))
    ) {
      setStatusFilter(null)
    }
    setSelection(only(id))
  }

  const applyOffset = (photo: PhotoSummary, candidate: OffsetCandidate): void => {
    const time = utcs.get(photo.id)
    if (!time?.wall) return
    const settings = settingsFor(photo.cameraKey)
    setTimeSettings((current) => ({
      ...current,
      [photo.cameraKey]: applyOffsetCandidate(settings, time, photo.offsetTimeOriginal, candidate),
    }))
  }

  const setPlacement = (id: string, position: Position | null): void =>
    setManual((current) => {
      const next = { ...current }
      if (position) next[id] = position
      else delete next[id]
      return next
    })

  const panels = usePanels()
  const outerLayout = useDefaultLayout({ id: 'stecknadel.layout.v1.outer', storage: localStorage })
  const centerLayout = useDefaultLayout({
    id: 'stecknadel.layout.v1.center',
    storage: localStorage,
  })

  const selectedCamera = library?.cameras.find((c) => c.key === cameraFilter) ?? null
  const loading = load.status === 'loading'

  return (
    <>
      <ResizablePanelGroup
        id="outer"
        orientation="horizontal"
        className="bg-panel-gutter p-panel-gutter text-sm"
        defaultLayout={outerLayout.defaultLayout}
        onLayoutChanged={(layout, meta) => {
          outerLayout.onLayoutChanged(layout, meta)
          if (meta.isUserInteraction) panels.rememberSizes(['cameras', 'metadata'])
        }}
      >
        <ResizablePanel
          id="cameras"
          data-testid="panel-cameras"
          panelRef={panels.refs.cameras}
          collapsible
          minSize={PANEL_MIN.cameras}
          defaultSize={PANEL_DEFAULT.cameras}
          groupResizeBehavior="preserve-pixel-size"
          onResize={panels.onResize('cameras')}
        >
          <aside
            aria-label="Cameras"
            data-panel="cameras"
            // Collapsed, it keeps its state (an open Dawarich fetch) but leaves the tab order.
            inert={!panels.open.cameras}
            className="flex h-full min-h-0 flex-col gap-panel-gutter text-sidebar-foreground"
          >
            {/* The panel's own chrome sits on the gutter: the cards below hold only data. */}
            <div className="flex shrink-0 items-center gap-1">
              {/* Onboarding is not a session yet: until a track is loaded the row only offers the
                  next step, not trip switching. */}
              {library && track ? (
                <SessionPicker
                  sessions={sessions}
                  current={session}
                  onSelect={requestSession}
                  onSave={() => setNamingSession(true)}
                  onChangeTrack={() => setTrackRequest({})}
                  onChangePhotos={requestChangePhotos}
                  onDelete={() => {
                    setDeleteError(null)
                    setConfirmDelete(true)
                  }}
                />
              ) : library ? null : (
                <div className="flex w-full items-center justify-between gap-1">
                  <Button size="sm" onClick={() => void openFolder()} disabled={loading}>
                    <FolderOpen />
                    Open folder
                  </Button>
                  {/* A saved trip is a way in that does not start from a folder. */}
                  {savedSessions.length > 0 && (
                    <OpenSessionButton sessions={savedSessions} onOpen={requestSession} />
                  )}
                </div>
              )}
              {/* Once a track is loaded the session picker takes this row; the dialog stays
                  mounted so "Change track…" can open it. */}
              <TrackDialog
                state={dawarich}
                defaultRange={fetchRange}
                openRequest={trackRequest}
                hidden={track !== null || !library}
                onState={setDawarich}
                onTrack={(next) => {
                  setTrack(next)
                  void refreshSessions()
                }}
              />
              <div className="ml-auto flex items-center gap-1">
                {session && track && (
                  <Button
                    size="icon-sm"
                    aria-label="New session"
                    title="New session"
                    data-testid="new-session"
                    onClick={() => requestSession(null)}
                  >
                    <Plus className="size-4.5" strokeWidth={2.25} />
                  </Button>
                )}
                {settings && (
                  <SettingsDialog
                    settings={settings}
                    onSaved={setSettings}
                    onPmtilesChosen={(next) => {
                      setSettings(next)
                      setMapRevision((r) => r + 1)
                    }}
                  />
                )}
              </div>
            </div>
            <div className="panel-edge shadow-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg bg-sidebar">
              {library ? (
                <div className="scroll-fade-y min-h-0 flex-1 overflow-y-auto p-panel-pad">
                  <CameraList
                    cameras={library.cameras}
                    timeLabels={timeLabels}
                    total={library.photos.length}
                    selectedKey={cameraFilter}
                    onSelect={setCameraFilter}
                    onRename={renameCamera}
                  />
                  {selectedCamera && (
                    // The same spacing the panel keeps under its rule: the border sits halfway
                    // between the camera row above and the heading below.
                    <div className="mt-3">
                      <CameraTimePanel
                        key={selectedCamera.key}
                        camera={selectedCamera}
                        settings={settingsFor(selectedCamera.key)}
                        origin={originOf(selectedCamera.key)}
                        tripZones={tripZones}
                        copySources={library.cameras
                          .filter((c) => {
                            const stats = cameraStats.get(c.key)
                            return (
                              c.key !== selectedCamera.key &&
                              originOf(c.key) !== 'default' &&
                              !(stats && allRecorded(settingsFor(c.key), stats, c.count))
                            )
                          })
                          .map((c) => ({
                            key: c.key,
                            name: c.name,
                            label: timeLabels.get(c.key)?.text ?? '',
                          }))}
                        onCopyFrom={(key) =>
                          setTimeSettings((current) => ({
                            ...current,
                            [selectedCamera.key]: copyZones(
                              settingsFor(selectedCamera.key),
                              settingsFor(key),
                            ),
                          }))
                        }
                        stats={cameraStats.get(selectedCamera.key) ?? EMPTY_CAMERA_STATS}
                        selectedCaptureTime={
                          selected?.cameraKey === selectedCamera.key ? selected.captureTime : null
                        }
                        onChange={(next) =>
                          setTimeSettings((current) => ({ ...current, [selectedCamera.key]: next }))
                        }
                      />
                    </div>
                  )}
                </div>
              ) : (
                <p className="m-auto text-muted-foreground">No photos selected yet</p>
              )}
            </div>
            {track && (
              <div className="panel-edge shadow-panel shrink-0 overflow-hidden rounded-lg bg-sidebar">
                <TrackPanel track={track} />
              </div>
            )}
          </aside>
        </ResizablePanel>
        {/* A closed panel leaves no room for a separator: its gutter would double the edge. */}
        <ResizableHandle style={panels.open.cameras ? undefined : { display: 'none' }} />

        <ResizablePanel id="center" data-testid="panel-center" minSize={CENTER_MIN_WIDTH}>
          <ResizablePanelGroup
            id="center-split"
            orientation="vertical"
            defaultLayout={centerLayout.defaultLayout}
            onLayoutChanged={(layout, meta) => {
              centerLayout.onLayoutChanged(layout, meta)
              if (meta.isUserInteraction) panels.rememberSizes(['photos'])
            }}
          >
            <ResizablePanel id="map" data-testid="panel-map" minSize={MAP_MIN_HEIGHT}>
              <main
                aria-label="Map"
                className="panel-edge shadow-panel relative h-full min-h-0 overflow-hidden rounded-lg bg-muted/40"
              >
                <MapPanel
                  mapSource={settings?.mapSource ?? null}
                  mapRevision={mapRevision}
                  library={library}
                  hasTrack={!!track && track.count > 0}
                  geometry={geometry}
                  preview={preview}
                  statuses={statuses}
                  utcs={utcs}
                  scope={cameraScope}
                  loadError={loadError}
                  retrying={retrying.length > 0}
                  onRetry={retryFailed}
                  selectedId={selectedId}
                  onSelect={selectFromMap}
                  onApplyOffset={applyOffset}
                  onManual={setPlacement}
                  onOpenFolder={() => void openFolder()}
                  onSelectTrack={() => setTrackRequest({})}
                />
                <div className="pointer-events-none absolute top-3 right-3 z-10 flex items-start gap-2">
                  <RecoveryMenu writes={writes} onChanged={reloadAfterRestore} />
                  {settings && library && (
                    <WriteDialog
                      open={writeOpen}
                      onOpenChange={setWriteOpen}
                      scopes={scopes}
                      snapshot={preview.snapshot}
                      previewRunning={preview.running}
                      writing={settings.writing}
                      onWritten={(result) =>
                        showWritten(
                          result.library,
                          result.report.rows
                            .filter((r) => r.outcome === 'written')
                            .map((r) => r.id),
                        )
                      }
                    />
                  )}
                  <PanelToggles panels={panels} />
                </div>
              </main>
            </ResizablePanel>
            <ResizableHandle style={panels.open.photos ? undefined : { display: 'none' }} />
            <ResizablePanel
              id="photos"
              data-testid="panel-photos"
              panelRef={panels.refs.photos}
              collapsible
              minSize={PANEL_MIN.photos}
              defaultSize={PANEL_DEFAULT.photos}
              groupResizeBehavior="preserve-pixel-size"
              onResize={panels.onResize('photos')}
            >
              {panels.open.photos && (
                <section
                  aria-label="Photos"
                  data-panel="photos"
                  className="panel-edge shadow-panel flex h-full min-h-0 flex-col overflow-hidden rounded-lg bg-background"
                  aria-busy={loading}
                >
                  {outside.length > 0 &&
                    track?.source.kind === 'dawarich' &&
                    load.status !== 'loading' && (
                      <div
                        role="status"
                        data-testid="outside-range"
                        className="flex shrink-0 items-center gap-2 border-b bg-amber-50 px-4 py-1.5 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                      >
                        <TriangleAlert className="size-4 shrink-0" />
                        <span className="flex-1">
                          The track doesn’t cover {outside.length.toLocaleString()}{' '}
                          {outside.length === 1 ? 'photo' : 'photos'}
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7"
                          onClick={() => {
                            const source = track.source as { start: string; end: string }
                            setTrackRequest({
                              range: rangeCovering(outside, {
                                start: source.start,
                                end: source.end,
                              }),
                            })
                          }}
                        >
                          Fetch wider range
                        </Button>
                      </div>
                    )}
                  {load.status === 'loading' && load.progress ? (
                    // While the folder dialog is open there is no progress yet: keep showing the current library.
                    <LoadingState progress={load.progress} />
                  ) : load.status === 'error' ? (
                    <p className="px-4 py-3 text-destructive">
                      Couldn’t open the folder: {load.message}
                    </p>
                  ) : !library ? null : library.photos.length === 0 ? (
                    <p className="px-4 py-3 text-muted-foreground">
                      No JPEG, HEIC or RAW photos in {library.folderName}.
                    </p>
                  ) : (
                    <>
                      <PhotosToolbar
                        view={view}
                        onView={(next) => {
                          setView(next)
                          localStorage.setItem(VIEW_KEY, next)
                        }}
                        cameras={panels.open.cameras ? [] : library.cameras}
                        cameraFilter={cameraFilter}
                        onCameraFilter={setCameraFilter}
                        groupCounts={groupCounts}
                        statusFilter={activeStatusFilter}
                        onStatusFilter={setStatusFilter}
                        tileSize={
                          view === 'grid'
                            ? {
                                ...TILE_WIDTHS,
                                value: tileWidth,
                                onChange: (width) => {
                                  setTileWidth(width)
                                  localStorage.setItem(TILE_KEY, String(width))
                                },
                              }
                            : null
                        }
                      />
                      <div className="min-h-0 flex-1">
                        {shownPhotos.length === 0 ? (
                          <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
                            <p>No photos match</p>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setStatusFilter(null)
                                setCameraFilter(null)
                              }}
                            >
                              Clear filters
                            </Button>
                          </div>
                        ) : view === 'list' ? (
                          <PhotoList
                            photos={shownPhotos}
                            cameraNames={cameraNames}
                            utcs={utcs}
                            statuses={statuses}
                            showCamera={cameraFilter === null && library.cameras.length > 1}
                            sort={sort}
                            onSort={setSort}
                            selection={selection}
                            onSelection={setSelection}
                            onWrite={() => setWriteOpen(true)}
                            writable={countWritable}
                          />
                        ) : (
                          <PhotoGrid
                            photos={shownPhotos}
                            cameraNames={cameraNames}
                            statuses={statuses}
                            showCamera={cameraFilter === null && library.cameras.length > 1}
                            tileWidth={tileWidth}
                            selection={selection}
                            onSelection={setSelection}
                            onWrite={() => setWriteOpen(true)}
                            writable={countWritable}
                          />
                        )}
                      </div>
                    </>
                  )}
                </section>
              )}
            </ResizablePanel>
          </ResizablePanelGroup>
        </ResizablePanel>
        <ResizableHandle
          style={panels.open.photos && panels.open.metadata ? undefined : { display: 'none' }}
        />
        <ResizablePanel
          id="metadata"
          data-testid="panel-metadata"
          panelRef={panels.refs.metadata}
          collapsible
          minSize={PANEL_MIN.metadata}
          defaultSize={PANEL_DEFAULT.metadata}
          groupResizeBehavior="preserve-pixel-size"
          onResize={panels.onResize('metadata')}
        >
          {panels.open.metadata && (
            <aside
              aria-label="Metadata"
              data-panel="metadata"
              className="panel-edge shadow-panel h-full min-h-0 overflow-hidden rounded-lg bg-background"
            >
              <MetadataPanel photo={selected} />
            </aside>
          )}
        </ResizablePanel>
      </ResizablePanelGroup>
      <SaveSessionDialog
        open={pendingSession !== null || namingSession}
        mode={pendingSession ? 'replace' : 'name'}
        onOpenChange={(open) => {
          if (open) return
          setPendingSession(null)
          setNamingSession(false)
        }}
        onSave={async (name) => {
          if (session) await window.stecknadel.nameSession({ id: session.id, name })
          await refreshSessions()
          setNamingSession(false)
          if (pendingSession) await finishPending(pendingSession)
        }}
        onDiscard={() => {
          const pending = pendingSession
          setPendingSession(null)
          if (pending) void finishPending(pending)
        }}
      />
      <Dialog
        open={confirmDelete}
        onOpenChange={(open) => {
          if (deleteBusy) return
          setConfirmDelete(open)
          if (!open) setDeleteError(null)
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete this session?</DialogTitle>
            <DialogDescription>
              Stecknadel forgets this trip: its folder, track and the changes you made. The photos
              themselves stay on disk, as do positions already written to them.
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <p role="alert" className="text-destructive text-sm">
              {deleteError}
            </p>
          )}
          <DialogFooter className="pt-2">
            <Button variant="ghost" disabled={deleteBusy} onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteBusy}
              onClick={() => {
                if (!session) return
                setDeleteBusy(true)
                setDeleteError(null)
                window.stecknadel
                  .deleteSession({ id: session.id })
                  .then(async (state) => {
                    applySession(state)
                    await refreshSessions()
                    setConfirmDelete(false)
                  })
                  .catch((error: unknown) => setDeleteError(ipcErrorMessage(error)))
                  .finally(() => setDeleteBusy(false))
              }}
            >
              Delete session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <UpdateNotice />
    </>
  )
}

function LoadingState({ progress }: { progress: LibraryProgress }): React.JSX.Element {
  const reading = progress.phase === 'reading' && progress.total > 0
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
      <p data-testid="library-progress" className="tabular-nums">
        {reading
          ? `Reading ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()} photos`
          : `Finding photos${progress.done ? ` · ${progress.done.toLocaleString()}` : ''}`}
      </p>
      <div className="h-1 w-64 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full origin-left bg-primary transition-transform duration-150 ease-out motion-reduce:transition-none"
          style={{ transform: `scaleX(${reading ? progress.done / progress.total : 0})` }}
        />
      </div>
    </div>
  )
}
