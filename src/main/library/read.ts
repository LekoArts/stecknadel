import { resolve } from 'node:path'
import type { CameraTags } from '@shared/cameras/identity'
import type { PhotoGps, SidecarTags } from '@shared/library'
import { type ExifTool, ExifToolTask } from 'exiftool-vendored'
import { unwrapInvalidUtf8Tags } from 'exiftool-vendored/dist/InvalidUtf8Bytes'
import { ReadRawTask } from 'exiftool-vendored/dist/ReadRawTask'
import { normPath } from '../tags'

export const LIBRARY_TAGS = [
  'Make',
  'Model',
  'LensModel',
  'Software',
  'SerialNumber',
  'InternalSerialNumber',
  'BodySerialNumber',
  'CameraSerialNumber',
  'DateTimeOriginal',
  'SubSecTimeOriginal',
  'CreateDate',
  'OffsetTimeOriginal',
  'GPSLatitude',
  'GPSLongitude',
  'GPSAltitude',
  'GPSAltitudeRef',
  'ImageSize',
  'Orientation',
  'FileType',
  'Error',
] as const

const PHOTO_FILE_TYPES = new Set([
  'JPEG',
  'HEIC',
  'HEIF',
  'CR3',
  'NEF',
  'NRW',
  'ARW',
  'SR2',
  'RAF',
  'DNG',
])

export interface PhotoTags {
  camera: CameraTags
  /** `YYYY:MM:DD HH:MM:SS` wall time from DateTimeOriginal, else CreateDate. */
  captureTime: string | null
  subSec: string | null
  offsetTimeOriginal: string | null
  gps: PhotoGps | null
  imageSize: string | null
  orientation: number
  error: string | null
}

const WALL_TIME = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/
const OFFSET = /^[+-]\d{2}:\d{2}$/

function wallTime(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const m = WALL_TIME.exec(value)
  if (!m || m[1] === '0000' || m[2] === '00' || m[3] === '00') return null
  return m[0]
}

const finite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

function gpsOf(raw: Record<string, unknown>): PhotoGps | null {
  const latitude = finite(raw.GPSLatitude)
  const longitude = finite(raw.GPSLongitude)
  if (latitude === null || longitude === null) return null
  let altitude = finite(raw.GPSAltitude)
  if (altitude !== null && altitude > 0 && Number(raw.GPSAltitudeRef) === 1) altitude = -altitude
  return { latitude, longitude, altitude }
}

/** Clean output only: any error or warning on stderr returns null. */
class ReadManyTask extends ExifToolTask<Record<string, unknown>[] | null> {
  protected parse(data: string, error?: Error): Record<string, unknown>[] | null {
    if (error || this.errors.length > 0 || this.warnings.length > 0) return null
    return JSON.parse(data) as Record<string, unknown>[]
  }
}

/** ExifTool prints paths with forward slashes on Windows; elsewhere a backslash is part of a name. */
const pathKey = (path: string): string => (process.platform === 'win32' ? normPath(path) : path)

const NOT_CLEAN = ['Error', 'Warning', 'ExifTool:Error', 'ExifTool:Warning']

/**
 * `readRaw` of many files in one ExifTool command, with the exact arguments `readRaw` sends for
 * one file, so each value is the same. A file is left out of the map when its read had any error
 * or warning: reading it alone gives `readRaw`'s own result for it.
 */
async function readRawMany(
  et: ExifTool,
  files: string[],
  readArgs: string[],
): Promise<Map<string, Record<string, unknown>>> {
  const out = new Map<string, Record<string, unknown>>()
  const opts = {
    readArgs,
    ignoreMinorErrors: et.options.ignoreMinorErrors,
    useMWG: et.options.useMWG,
  }
  try {
    // The last argument is the file. Throws for a path ExifTool can't take as an argument.
    const args = ReadRawTask.for(files[0], opts).args.slice(0, -1)
    const entries = await et.enqueueTask(
      () => new ReadManyTask([...args, ...files.map((f) => resolve(f))], opts),
      false,
    )
    for (const entry of entries ?? []) {
      const { tags } = unwrapInvalidUtf8Tags(entry)
      if (typeof tags.SourceFile !== 'string' || NOT_CLEAN.some((k) => k in tags)) continue
      out.set(pathKey(tags.SourceFile), tags)
    }
  } catch {
    // Every file of the batch is read alone.
  }
  return out
}

/** Files per ExifTool command: a fixed cost per command dwarfs the cost per file. */
const BATCH = 50

/**
 * Reads each file through the process pool, batched, spread over every process. Each result is
 * what `readOne` returns for the file: a batched read that wasn't clean is redone by `readOne`.
 */
async function readEach<T>(
  et: ExifTool,
  files: string[],
  readArgs: string[],
  ofRaw: (raw: Record<string, unknown>) => T,
  readOne: (file: string) => Promise<T>,
  onEach?: () => void,
): Promise<T[]> {
  const size = Math.max(1, Math.min(BATCH, Math.ceil(files.length / et.options.maxProcs)))
  const chunks: string[][] = []
  for (let i = 0; i < files.length; i += size) chunks.push(files.slice(i, i + size))
  const results = await Promise.all(
    chunks.map(async (chunk) => {
      const raws = await readRawMany(et, chunk, readArgs)
      return Promise.all(
        chunk.map(async (file) => {
          const raw = raws.get(pathKey(resolve(file)))
          const result = raw ? ofRaw(raw) : await readOne(file)
          onEach?.()
          return result
        }),
      )
    }),
  )
  return results.flat()
}

/** `-n` keeps GPS numeric and signed. */
const PHOTO_READ_ARGS = ['-fast', '-n', ...LIBRARY_TAGS.map((tag) => `-${tag}`)]

/** Reads the library tags of one file. */
export async function readPhotoTags(et: ExifTool, file: string): Promise<PhotoTags> {
  try {
    return photoTagsOf(await et.readRaw(file, { readArgs: PHOTO_READ_ARGS }))
  } catch (error) {
    return {
      camera: {},
      captureTime: null,
      subSec: null,
      offsetTimeOriginal: null,
      gps: null,
      imageSize: null,
      orientation: 1,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

function photoTagsOf(raw: Record<string, unknown>): PhotoTags {
  const offset = typeof raw.OffsetTimeOriginal === 'string' ? raw.OffsetTimeOriginal.trim() : ''
  const subSec = raw.SubSecTimeOriginal
  const errors = Array.isArray(raw.errors) ? raw.errors.filter(Boolean).map(String) : []
  if (typeof raw.Error === 'string') errors.unshift(raw.Error)
  const fileType = typeof raw.FileType === 'string' ? raw.FileType : null
  if (!fileType || !PHOTO_FILE_TYPES.has(fileType)) {
    errors.unshift(
      fileType ? `Not a photo (contents look like ${fileType})` : 'Unrecognised file contents',
    )
  }
  return {
    camera: {
      Make: raw.Make,
      Model: raw.Model,
      LensModel: raw.LensModel,
      Software: raw.Software,
      SerialNumber: raw.SerialNumber,
      InternalSerialNumber: raw.InternalSerialNumber,
      BodySerialNumber: raw.BodySerialNumber,
      CameraSerialNumber: raw.CameraSerialNumber,
    },
    captureTime: wallTime(raw.DateTimeOriginal) ?? wallTime(raw.CreateDate),
    subSec: subSec === undefined || subSec === null || subSec === '' ? null : String(subSec),
    offsetTimeOriginal: OFFSET.test(offset) ? offset : null,
    gps: gpsOf(raw),
    imageSize: typeof raw.ImageSize === 'string' ? raw.ImageSize : null,
    orientation: finite(raw.Orientation) ?? 1,
    error: errors[0] ?? null,
  }
}

/** Reads all files through the ExifTool process pool. `onProgress` is called after every file. */
export function readAll(
  et: ExifTool,
  files: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<PhotoTags[]> {
  let done = 0
  return readEach(
    et,
    files,
    PHOTO_READ_ARGS,
    photoTagsOf,
    (f) => readPhotoTags(et, f),
    () => {
      done += 1
      onProgress?.(done, files.length)
    },
  )
}

const SIDECAR_READ_ARGS = [
  '-n',
  '-XMP-exif:GPSLatitude',
  '-XMP-exif:GPSLongitude',
  '-XMP-exif:GPSAltitude',
  '-XMP-exif:GPSAltitudeRef',
  '-XMP-exif:DateTimeOriginal',
]

function sidecarTagsOf(raw: Record<string, unknown>): SidecarTags {
  const dto = raw.DateTimeOriginal
  return {
    gps: gpsOf(raw),
    dateTimeOriginal: typeof dto === 'string' ? dto : dto === undefined ? null : String(dto),
  }
}

/** GPS and `DateTimeOriginal` of an existing `.xmp` sidecar; null when it can't be read. */
export async function readSidecarTags(et: ExifTool, file: string): Promise<SidecarTags | null> {
  try {
    return sidecarTagsOf(await et.readRaw(file, { readArgs: SIDECAR_READ_ARGS }))
  } catch {
    return null
  }
}

/** `readSidecarTags` of every file, through the process pool. */
export function readAllSidecars(et: ExifTool, files: string[]): Promise<(SidecarTags | null)[]> {
  return readEach(et, files, SIDECAR_READ_ARGS, sidecarTagsOf, (f) => readSidecarTags(et, f))
}
