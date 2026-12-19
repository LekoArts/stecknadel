import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ExifTool } from 'exiftool-vendored'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { runRaw } from '../exiftool-raw'
import { readAll, readAllSidecars, readPhotoTags, readSidecarTags } from './read'

const fixtures = join(__dirname, '../../../test/fixtures')
let et: ExifTool
let dir: string

beforeAll(async () => {
  et = new ExifTool({ maxProcs: 2 })
  dir = await mkdtemp(join(tmpdir(), 'steck-read-'))
})
afterAll(async () => {
  await et.end()
  await rm(dir, { recursive: true, force: true })
})

describe('readPhotoTags', () => {
  it('reads camera identity and capture time from the generated smoke JPEG', async () => {
    const tags = await readPhotoTags(et, join(fixtures, 'generated/smoke.jpg'))
    expect(tags.error).toBeNull()
    expect(tags.captureTime).toBe('2026:06:01 08:30:00')
    expect(tags.camera.Make).toBeTruthy()
    expect(tags.gps).toBeNull()
  })

  it('returns signed GPS with altitude below sea level', async () => {
    const file = join(dir, 'gps.jpg')
    await copyFile(join(fixtures, 'generated/smoke.jpg'), file)
    await et.write(
      file,
      { GPSLatitude: -33.5, GPSLongitude: 151.2, GPSAltitude: -10 },
      { writeArgs: ['-overwrite_original'] },
    )
    const tags = await readPhotoTags(et, file)
    expect(tags.gps).toEqual({ latitude: -33.5, longitude: 151.2, altitude: -10 })
  })

  it('reads SubSecTimeOriginal from the CR3 fixture', async () => {
    const tags = await readPhotoTags(et, join(fixtures, 'cache/Canon-EOS-R.CR3'))
    expect(tags.captureTime).toBe('2021:05:10 16:58:14')
    expect(tags.subSec).toBe('40')
  })

  it('reports an error for an unreadable file without throwing', async () => {
    const file = join(dir, 'broken.jpg')
    await writeFile(file, 'not a jpeg')
    const tags = await readPhotoTags(et, file)
    expect(tags.error).toBe('Not a photo (contents look like TXT)')
    expect(tags.captureTime).toBeNull()
  })

  it('reads every fixture format without errors', async () => {
    for (const name of [
      'Canon-EOS-R.CR3',
      'Nikon-Z6.NEF',
      'Sony-a7III.ARW',
      'Fujifilm-X-T4.RAF',
      'Ricoh-GR-III.DNG',
    ]) {
      const tags = await readPhotoTags(et, join(fixtures, 'cache', name))
      expect(tags.error, name).toBeNull()
      expect(tags.camera.Model, name).toBeTruthy()
    }
  })

  it('reads the HEIC fixture (which carries no camera tags) without errors', async () => {
    const tags = await readPhotoTags(et, join(fixtures, 'cache/exiftool-QuickTime.heic'))
    expect(tags.error).toBeNull()
  })

  it('readAll preserves order and reports progress', async () => {
    const files = [join(fixtures, 'generated/smoke.jpg'), join(fixtures, 'cache/Canon-EOS-R.CR3')]
    const seen: number[] = []
    const all = await readAll(et, files, (done) => seen.push(done))
    expect(all.map((t) => t.captureTime)).toEqual(['2026:06:01 08:30:00', '2021:05:10 16:58:14'])
    expect(seen).toEqual([1, 2])
  })
})

describe('batched reads', () => {
  const formats = [
    'generated/smoke.jpg',
    'cache/Canon-EOS-R.CR3',
    'cache/Nikon-Z6.NEF',
    'cache/Sony-a7III.ARW',
    'cache/Fujifilm-X-T4.RAF',
    'cache/Ricoh-GR-III.DNG',
    'cache/exiftool-QuickTime.heic',
    'cache/exiftool-CanonRaw.cr3',
    'cache/exiftool-DNG.dng',
    'cache/exiftool-FujiFilm.raf',
    'cache/exiftool-Nikon.nef',
  ].map((f) => join(fixtures, f))

  it('read clean files in batches and give each what it reads alone', async () => {
    const alone = await Promise.all(formats.map((f) => readPhotoTags(et, f)))
    const readRaw = vi.spyOn(et, 'readRaw')
    try {
      expect(await readAll(et, formats)).toEqual(alone)
      expect(readRaw).not.toHaveBeenCalled()
    } finally {
      readRaw.mockRestore()
    }
  })

  it('give unreadable and missing files the result they get alone', async () => {
    const text = join(dir, 'text.jpg')
    const empty = join(dir, 'empty.jpg')
    await writeFile(text, 'not a jpeg')
    await writeFile(empty, '')
    const files = [...formats, text, empty, join(dir, 'missing.jpg')]
    const alone = await Promise.all(files.map((f) => readPhotoTags(et, f)))
    expect(alone.at(-1)?.error).toBeTruthy()
    expect(await readAll(et, files)).toEqual(alone)
  })

  it('read sidecars as readSidecarTags does, null for an unreadable one', async () => {
    const sidecar = join(dir, 'a.xmp')
    await et.write(
      sidecar,
      {
        GPSLatitude: -33.5,
        GPSLongitude: 151.2,
        GPSAltitude: -10,
        DateTimeOriginal: '2026:06:01 08:30:00',
      },
      { writeArgs: ['-overwrite_original'] },
    )
    const bare = join(dir, 'bare.xmp')
    await et.write(bare, { Title: 'x' }, { writeArgs: ['-overwrite_original'] })
    const files = [sidecar, bare, join(dir, 'missing.xmp')]
    const alone = await Promise.all(files.map((f) => readSidecarTags(et, f)))
    expect(alone[0]?.gps).toEqual({ latitude: -33.5, longitude: 151.2, altitude: -10 })
    expect(alone[2]).toBeNull()
    expect(await readAllSidecars(et, files)).toEqual(alone)
  })

  // Windows names can't hold a newline, and there a backslash is the separator.
  it.skipIf(process.platform === 'win32')(
    'give names ExifTool cannot take as arguments, or with backslashes, their own results',
    async () => {
      const own = await mkdtemp(join(tmpdir(), 'steck-read-'))
      await mkdir(join(own, 'a'))
      const newline = join(own, 'new\nline.jpg')
      const slash = join(own, 'a', 'b.jpg')
      const backslash = join(own, 'a\\b.jpg')
      await copyFile(join(fixtures, 'generated/smoke.jpg'), newline)
      for (const [file, when] of [
        [slash, '2026:06:02 09:00:00'],
        [backslash, '2026:06:03 10:00:00'],
      ]) {
        await copyFile(join(fixtures, 'generated/smoke.jpg'), file)
        await runRaw(et, ['-overwrite_original', `-DateTimeOriginal=${when}`, file])
      }
      // Two per batch: the look-alike paths share one, the newline leads the other.
      const files = [slash, backslash, newline, join(fixtures, 'generated/smoke.jpg')]
      const alone = await Promise.all(files.map((f) => readPhotoTags(et, f)))
      expect(alone.slice(0, 2).map((t) => t.captureTime)).toEqual([
        '2026:06:02 09:00:00',
        '2026:06:03 10:00:00',
      ])
      expect(await readAll(et, files)).toEqual(alone)
      await rm(own, { recursive: true, force: true })
    },
  )

  it('report progress once per file across many batches', async () => {
    const own = await mkdtemp(join(tmpdir(), 'steck-read-'))
    const files = Array.from({ length: 130 }, (_, i) => join(own, `IMG_${i}.jpg`))
    await Promise.all(files.map((f) => copyFile(join(fixtures, 'generated/smoke.jpg'), f)))
    const seen: number[] = []
    const all = await readAll(et, files, (done, total) => {
      expect(total).toBe(130)
      seen.push(done)
    })
    expect(all).toHaveLength(130)
    expect(all.every((t) => t.captureTime === '2026:06:01 08:30:00')).toBe(true)
    expect(seen).toEqual(files.map((_, i) => i + 1))
    await rm(own, { recursive: true, force: true })
  })
})
