import type { CameraSummary, PhotoSummary } from '@shared/library'
import type { CameraTimeSettings } from '@shared/time/cameraSettings'
import type { PhotoUtc } from '@shared/time/toUtc'
import { Temporal } from 'temporal-polyfill'
import { describe, expect, it } from 'vitest'
import { allRecorded, cameraStats, cameraTimeLabels, EMPTY_CAMERA_STATS } from './cameraStats'

function photo(id: string, extra: Partial<PhotoSummary> = {}): PhotoSummary {
  return {
    id,
    name: `${id}.jpg`,
    relDir: '',
    format: 'JPEG',
    cameraKey: 'a',
    captureTime: null,
    subSec: null,
    offsetTimeOriginal: null,
    gps: null,
    orientation: 1,
    sidecar: null,
    sidecarCollision: false,
    readError: null,
    ...extra,
  }
}

const time = (iso: string, warnings: PhotoUtc['warnings'] = []): PhotoUtc => ({
  utc: Temporal.Instant.from(iso),
  source: 'segment',
  offsetSeconds: 0,
  wall: Temporal.PlainDateTime.from(iso.slice(0, 19)),
  warnings,
})

const noTime = (): PhotoUtc => ({ utc: null, source: null, wall: null, warnings: [] })

const settings = (extra: Partial<CameraTimeSettings> = {}): CameraTimeSettings => ({
  segments: [{ tz: { kind: 'zone', id: 'America/Vancouver' }, driftSeconds: 0 }],
  useRecordedOffsets: true,
  confirmed: true,
  ...extra,
})

const camera = (key: string, count: number): CameraSummary => ({
  key,
  name: key.toUpperCase(),
  defaultName: key,
  make: null,
  model: null,
  serial: null,
  count,
  formats: ['JPEG'],
  recordsOffsets: false,
})

describe('cameraStats', () => {
  it('counts time problems, recorded offsets and the earliest photo per camera', () => {
    const utcs = new Map<string, PhotoUtc>([
      ['a1', noTime()],
      ['a2', time('2026-11-07T20:00:00Z', ['ambiguous-local-time'])],
      ['a3', time('2026-11-08T20:00:00Z', ['offset-conflict'])],
    ])
    const stats = cameraStats(
      [
        photo('a1', { captureTime: '2026:11:08 12:00:00', offsetTimeOriginal: '-07:00' }),
        photo('a2', { captureTime: '2026:11:07 13:00:00', offsetTimeOriginal: '-08:00' }),
        photo('a3', { captureTime: '2026:11:06 13:00:00', offsetTimeOriginal: '-07:00' }),
        photo('b1', { cameraKey: 'b' }),
      ],
      utcs,
    )
    const a = stats.get('a')
    expect(a).toMatchObject({ noTime: 1, ambiguous: 1, conflict: 1, recorded: 3 })
    // Distinct offsets, sorted; the first capture time in EXIF order.
    expect(a?.offsets).toEqual(['-07:00', '-08:00'])
    expect(a?.first).toBe('2026:11:06 13:00:00')
    const b = stats.get('b')
    // `b1` has no computed time yet: counted as missing one.
    expect(b).toMatchObject({ noTime: 1, recorded: 0, first: null })
    expect(b?.offsets).toEqual([])
  })

  it('does not share the empty fallback’s arrays between cameras', () => {
    const stats = cameraStats([photo('a1', { offsetTimeOriginal: '-07:00' })], new Map())
    expect(stats.get('a')?.offsets).toEqual(['-07:00'])
    expect(EMPTY_CAMERA_STATS.offsets).toEqual([])
  })
})

describe('allRecorded', () => {
  it('needs the recorded offsets to be used and to cover every photo', () => {
    const stats = { ...EMPTY_CAMERA_STATS, recorded: 2, offsets: ['-07:00'] }
    expect(allRecorded(settings(), stats, 2)).toBe(true)
    expect(allRecorded(settings({ useRecordedOffsets: false }), stats, 2)).toBe(false)
    expect(allRecorded(settings(), stats, 3)).toBe(false)
    expect(allRecorded(settings(), stats, 0)).toBe(false)
  })
})

describe('cameraTimeLabels', () => {
  const recorded = { ...EMPTY_CAMERA_STATS, recorded: 2, offsets: ['-07:00', '-08:00'] }

  it('says when the photos carry the offsets', () => {
    const labels = cameraTimeLabels([camera('a', 2)], { a: settings() }, new Map([['a', recorded]]))
    expect(labels.get('a')).toEqual({
      text: 'Saved in photos: UTC−07:00, UTC−08:00',
      unconfirmed: false,
      fromPhotos: true,
    })
  })

  it('says how often the zone changes and whether the user confirmed it', () => {
    const two = {
      ...settings({
        segments: [
          { tz: { kind: 'zone', id: 'America/Vancouver' }, driftSeconds: 0 },
          { tz: { kind: 'zone', id: 'America/Los_Angeles' }, driftSeconds: 0 },
        ],
      }),
      confirmed: false,
    }
    const labels = cameraTimeLabels([camera('a', 2)], { a: two }, new Map())
    expect(labels.get('a')).toEqual({
      text: 'America/Vancouver + 1 change',
      unconfirmed: true,
      fromPhotos: false,
    })
  })
})
