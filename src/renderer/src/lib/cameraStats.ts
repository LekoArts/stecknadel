import type { CameraSummary, PhotoSummary } from '@shared/library'
import type { CameraTimeSettings } from '@shared/time/cameraSettings'
import type { PhotoUtc } from '@shared/time/toUtc'
import { offsetLabel, tzLabel } from './time'

export interface CameraTimeStats {
  noTime: number
  ambiguous: number
  conflict: number
  recorded: number
  /** Distinct offsets the camera recorded, sorted. */
  offsets: string[]
  /** The earliest capture time (EXIF format), for showing zone offsets as they were. */
  first: string | null
}

/** What a camera with no photos in the library shows: shared, so it must never be written to. */
export const EMPTY_CAMERA_STATS: Readonly<CameraTimeStats> = Object.freeze({
  noTime: 0,
  ambiguous: 0,
  conflict: 0,
  recorded: 0,
  offsets: [],
  first: null,
})

/** What a camera's photos carry: capture-time problems, recorded offsets, earliest photo. */
export function cameraStats(
  photos: readonly PhotoSummary[],
  utcs: Map<string, PhotoUtc>,
): Map<string, CameraTimeStats> {
  const stats = new Map<string, CameraTimeStats>()
  for (const p of photos) {
    const s = stats.get(p.cameraKey) ?? { ...EMPTY_CAMERA_STATS, offsets: [] }
    const time = utcs.get(p.id)
    if (!time?.utc) s.noTime++
    if (time?.warnings.includes('ambiguous-local-time')) s.ambiguous++
    if (time?.warnings.includes('offset-conflict')) s.conflict++
    if (p.offsetTimeOriginal) {
      s.recorded++
      if (!s.offsets.includes(p.offsetTimeOriginal)) s.offsets.push(p.offsetTimeOriginal)
    }
    // EXIF date strings sort chronologically.
    if (p.captureTime && (s.first === null || p.captureTime < s.first)) s.first = p.captureTime
    stats.set(p.cameraKey, s)
  }
  for (const s of stats.values()) s.offsets.sort()
  return stats
}

export interface CameraTimeLabel {
  text: string
  unconfirmed: boolean
  /** The text already says the photos carry their offsets. */
  fromPhotos: boolean
}

/** Every photo carries its own offset and it's used: the zone settings don't apply. */
export const allRecorded = (settings: CameraTimeSettings, stats: CameraTimeStats, count: number) =>
  settings.useRecordedOffsets && count > 0 && stats.recorded === count

/** The one-line time summary next to each camera in the list. */
export function cameraTimeLabels(
  cameras: readonly CameraSummary[],
  settings: Record<string, CameraTimeSettings>,
  stats: Map<string, CameraTimeStats>,
): Map<string, CameraTimeLabel> {
  const labels = new Map<string, CameraTimeLabel>()
  for (const camera of cameras) {
    const s = settings[camera.key]
    const cameraStats = stats.get(camera.key)
    if (cameraStats && allRecorded(s, cameraStats, camera.count)) {
      labels.set(camera.key, {
        text: `Saved in photos: ${cameraStats.offsets.map(offsetLabel).join(', ')}`,
        unconfirmed: false,
        fromPhotos: true,
      })
      continue
    }
    const changes = s.segments.length - 1
    labels.set(camera.key, {
      text: `${tzLabel(s.segments[0].tz)}${changes ? ` + ${changes} change${changes === 1 ? '' : 's'}` : ''}`,
      unconfirmed: !s.confirmed,
      fromPhotos: false,
    })
  }
  return labels
}
