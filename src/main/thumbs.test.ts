import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ExifTool } from 'exiftool-vendored'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { runRaw } from './exiftool-raw'
import { embeddedJpeg, type ImageOps, jpegSize, rotationFor, ThumbnailCache } from './thumbs'

const fixtures = join(__dirname, '../../test/fixtures')
let et: ExifTool
let dir: string
let osCalls: string[]

/** Node has no nativeImage: "resizing" passes the embedded JPEG through, the OS thumbnailer is absent. */
const ops: ImageOps = {
  resizeJpeg: (jpeg) => jpeg,
  osThumbnail: async (file) => {
    osCalls.push(file)
    return null
  },
}

beforeAll(async () => {
  et = new ExifTool({ maxProcs: 2 })
  dir = await mkdtemp(join(tmpdir(), 'steck-thumbs-'))
})
afterAll(async () => {
  await et.end()
  await rm(dir, { recursive: true, force: true })
})

const withEmbedded = [
  'Canon-EOS-R.CR3',
  'Fujifilm-X-T4.RAF',
  'Nikon-Z6.NEF',
  'Ricoh-GR-III.DNG',
  'Sony-a7III.ARW',
  'exiftool-FujiFilm.raf',
]
const withoutEmbedded = [
  'exiftool-CanonRaw.cr3',
  'exiftool-DNG.dng',
  'exiftool-Nikon.nef',
  'exiftool-QuickTime.heic',
]

describe('ThumbnailCache', () => {
  it('yields a JPEG ≥ 64 px wide for every fixture with an embedded preview', async () => {
    const cache = new ThumbnailCache(dir, et, ops)
    for (const name of withEmbedded) {
      const result = await cache.get(join(fixtures, 'cache', name), 1)
      expect(result.url, name).toMatch(/^stecknadel-thumb:\/\/thumb\/[0-9a-f]{40}\.jpg$/)
      const file = cache.resolve(new URL(result.url as string).pathname) as string
      const size = jpegSize(await readFile(file))
      expect(size?.width, name).toBeGreaterThanOrEqual(64)
    }
  })

  it('prefers a ≥ 256 px preview over a 160 px embedded thumbnail', async () => {
    const cache = new ThumbnailCache(dir, et, ops)
    const result = await cache.get(join(fixtures, 'cache/Fujifilm-X-T4.RAF'), 1)
    const file = cache.resolve(new URL(result.url as string).pathname) as string
    expect(jpegSize(await readFile(file))?.width).toBe(4416)
  })

  it('falls back to the OS thumbnailer, then the placeholder, without an embedded preview', async () => {
    osCalls = []
    const cache = new ThumbnailCache(dir, et, ops)
    for (const name of [...withoutEmbedded, '../generated/smoke.jpg']) {
      const file = join(fixtures, 'cache', name)
      expect(await cache.get(file, 1), name).toEqual({ url: null, rotate: 0 })
      expect(osCalls, name).toContain(file)
    }
  })

  it('serves cached results without re-extracting', async () => {
    const file = join(fixtures, 'cache/Ricoh-GR-III.DNG')
    const own = await mkdtemp(join(tmpdir(), 'steck-thumbs-'))
    const first = await new ThumbnailCache(own, et, ops).get(file, 6)
    expect(first.rotate).toBe(90)
    const failing: ImageOps = {
      resizeJpeg: () => {
        throw new Error('should not resize again')
      },
      osThumbnail: async () => null,
    }
    expect(await new ThumbnailCache(own, et, failing).get(file, 6)).toEqual(first)
    await rm(own, { recursive: true, force: true })
  })

  it('only resolves cache IDs to files inside the cache dir', () => {
    const cache = new ThumbnailCache(dir, et, ops)
    const id = 'a'.repeat(40)
    expect(cache.resolve(`/${id}.jpg`)).toBe(join(dir, `${id}.jpg`))
    for (const bad of [
      '/../../etc/passwd',
      `/${id}.json`,
      `/${id}.jpg/../x`,
      `/sub/${id}.jpg`,
      '/%2e%2e%2fetc.jpg',
      `/${'A'.repeat(40)}.jpg`,
      '',
    ]) {
      expect(cache.resolve(bad), bad).toBeNull()
    }
  })

  it('writes only JPEGs and metadata into the cache dir', async () => {
    const files = await readdir(dir)
    expect(files.every((f) => /^[0-9a-f]{40}\.(jpg|json)$/.test(f))).toBe(true)
  })
})

describe('embeddedJpeg', () => {
  /** One `extractBinaryTagToBuffer` command per tag, in order: the choice embeddedJpeg must keep. */
  async function onePerTag(file: string): Promise<Buffer | null> {
    let small: Buffer | null = null
    for (const tag of ['ThumbnailImage', 'PreviewImage', 'JpgFromRaw']) {
      const buf = await et.extractBinaryTagToBuffer(tag, file).catch(() => null)
      const size = buf && jpegSize(buf)
      if (!buf || !size || size.width < 64) continue
      if (Math.max(size.width, size.height) >= 256) return buf
      small ??= buf
    }
    return small
  }

  it('picks the same image as extracting one tag at a time', async () => {
    const own = await mkdtemp(join(tmpdir(), 'steck-thumbs-'))
    // A JPEG whose only embedded image is a 160 px thumbnail, as most cameras write.
    const small = join(own, 'small.jpg')
    await writeFile(
      small,
      await et.extractBinaryTagToBuffer(
        'ThumbnailImage',
        join(fixtures, 'cache/Fujifilm-X-T4.RAF'),
      ),
    )
    const withThumb = join(own, 'with-thumb.jpg')
    await copyFile(join(fixtures, 'generated/smoke.jpg'), withThumb)
    await runRaw(et, ['-overwrite_original', `-ThumbnailImage<=${small}`, withThumb])
    const broken = join(own, 'broken.jpg')
    await writeFile(broken, 'not a jpeg')
    const files = [
      ...[...withEmbedded, ...withoutEmbedded].map((n) => join(fixtures, 'cache', n)),
      join(fixtures, 'generated/smoke.jpg'),
      withThumb,
      broken,
      join(own, 'missing.jpg'),
    ]
    expect(jpegSize((await embeddedJpeg(et, withThumb)) as Buffer)?.width).toBe(160)
    for (const file of files)
      expect(await embeddedJpeg(et, file), file).toEqual(await onePerTag(file))
    await rm(own, { recursive: true, force: true })
  })

  it('extracts tag by tag when the combined command fails', async () => {
    const raf = join(fixtures, 'cache/Fujifilm-X-T4.RAF')
    const enqueue = vi.spyOn(et, 'enqueueTask').mockRejectedValueOnce(new Error('timed out'))
    try {
      expect(await embeddedJpeg(et, raf)).toEqual(await onePerTag(raf))
    } finally {
      enqueue.mockRestore()
    }
  })

  it.skipIf(process.platform === 'win32')(
    'falls back for a name ExifTool cannot take as an argument',
    async () => {
      const own = await mkdtemp(join(tmpdir(), 'steck-thumbs-'))
      const newline = join(own, 'new\nline.jpg')
      await copyFile(join(fixtures, 'generated/smoke.jpg'), newline)
      expect(await embeddedJpeg(et, newline)).toBeNull()
      await rm(own, { recursive: true, force: true })
    },
  )
})

describe('rotationFor', () => {
  it('maps EXIF orientation to clockwise degrees', () => {
    expect([1, 3, 6, 8, 0].map(rotationFor)).toEqual([0, 180, 90, 270, 0])
  })
})

describe('ThumbnailCache bookkeeping', () => {
  it('forgets a settled job, so a cleared cache is rebuilt', async () => {
    const own = await mkdtemp(join(tmpdir(), 'steck-thumbs-'))
    const file = join(fixtures, 'cache/Fujifilm-X-T4.RAF')
    let extractions = 0
    const counted: ImageOps = {
      ...ops,
      resizeJpeg: (jpeg) => {
        extractions += 1
        return jpeg
      },
    }
    const cache = new ThumbnailCache(own, et, counted)
    await cache.get(file, 1)
    expect(extractions).toBe(1)

    // Wiping the cache on disk must be enough: a retained job would answer from memory.
    await rm(own, { recursive: true, force: true })
    await mkdir(own)
    await cache.get(file, 1)
    expect(extractions).toBe(2)
    await rm(own, { recursive: true, force: true })
  })

  it('extracts once for requests that overlap', async () => {
    const own = await mkdtemp(join(tmpdir(), 'steck-thumbs-'))
    let extractions = 0
    const counted: ImageOps = {
      ...ops,
      resizeJpeg: (jpeg) => {
        extractions += 1
        return jpeg
      },
    }
    const cache = new ThumbnailCache(own, et, counted)
    const file = join(fixtures, 'cache/Fujifilm-X-T4.RAF')
    const [a, b] = await Promise.all([cache.get(file, 1), cache.get(file, 1)])
    expect(a).toEqual(b)
    expect(extractions).toBe(1)
    await rm(own, { recursive: true, force: true })
  })
})
