import { z } from 'zod'
import type { LibrarySnapshot } from './library'
import { PHOTO_ID_PATTERN } from './library'
import { positionSchema } from './preview'
import { cameraTimeSettingsSchema } from './time/cameraSettings'
import type { TrackSummary } from './track/types'

/**
 * A session is one trip's working state: the photo folder, the track, and every input given
 * before the write. The app saves it as you go; only the name is explicit.
 *
 * Photo IDs, camera keys and journal IDs inside it are the stable IDs the app already uses, so
 * placements and camera settings survive relaunches. Paths never reach the renderer.
 */
export const sessionInputsSchema = z.strictObject({
  /** Camera time settings, by camera key. */
  timeSettings: z.record(z.string().min(1).max(500), cameraTimeSettingsSchema),
  /** Manual placements, by photo ID. */
  manual: z.record(z.string().regex(PHOTO_ID_PATTERN), positionSchema),
  cameraFilter: z.string().min(1).max(500).nullable(),
  statusFilter: z.enum(['attention', 'placed', 'has-gps']).nullable(),
})

export type SessionInputs = z.infer<typeof sessionInputsSchema>

export const emptySessionInputs = (): SessionInputs => ({
  timeSettings: {},
  manual: {},
  cameraFilter: null,
  statusFilter: null,
})

/** One write made while the session was open: enough to find its journal and its backups. */
export interface SessionWrite {
  id: string
  photos: number
}

/** What the session picker shows: no paths, no photos, no track points. */
export interface SessionSummary {
  id: string
  /** Null while untitled: the one session that is not saved yet. */
  name: string | null
  createdAt: number
  updatedAt: number
  folderName: string | null
  track: TrackSummary | null
  writes: SessionWrite[]
}

export function sessionWrittenPhotos(session: SessionSummary): number {
  return session.writes.reduce((sum, w) => sum + w.photos, 0)
}

/** Everything opening a session puts back in the renderer. */
export interface SessionState {
  summary: SessionSummary | null
  library: LibrarySnapshot | null
  track: TrackSummary | null
  inputs: SessionInputs
}
