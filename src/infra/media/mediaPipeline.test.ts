import {
  EmptyMediaError,
  InvalidMediaSignatureError,
} from '#domain/media/magicBytes'
import { crc32 } from '#domain/media/metadata/crc32'
import { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { isErrorResult, isSuccessResult } from '#utils/result'
import type { FetchLike } from './hlsDownloader'
import { HlsDownloader } from './hlsDownloader'
import { MediaPipeline } from './mediaPipeline'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const makeResponse = (bytes: Uint8Array, status = 200): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => decoder.decode(bytes),
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  }) as unknown as Response

const makeValidPng = (): Uint8Array => {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const chunk = (type: string, data: Uint8Array) => {
    const t = encoder.encode(type)
    const out = new Uint8Array(12 + data.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, data.length, false)
    out.set(t, 4)
    out.set(data, 8)
    view.setUint32(8 + data.length, crc32(t, data), false)
    return out
  }
  const ihdr = chunk('IHDR', new Uint8Array(13))
  const idat = chunk('IDAT', new Uint8Array([1, 2, 3, 4]))
  const iend = chunk('IEND', new Uint8Array(0))
  const out = new Uint8Array(
    sig.length + ihdr.length + idat.length + iend.length
  )
  let p = 0
  for (const part of [sig, ihdr, idat, iend]) {
    out.set(part, p)
    p += part.length
  }
  return out
}

const sampleMetadata = MediaMetadata.create({
  creator: 'Alice (@alice)',
  sourceUrl: 'https://x.com/alice/status/1',
  description: 'Hello world',
  hashtags: ['art'],
  createdAt: new Date('2026-01-01T00:00:00Z'),
})

describe('MediaPipeline', () => {
  it('injects metadata into valid PNG when embedMetadata is enabled', async () => {
    const png = makeValidPng()
    const fetchFn: FetchLike = async () => makeResponse(png)
    const pipeline = new MediaPipeline({ fetchFn, warn: jest.fn() })

    const result = await pipeline.process({
      url: 'https://pbs.twimg.com/media/a?format=png&name=orig',
      mediaType: 'image',
      metadata: sampleMetadata,
      embedMetadata: true,
    })

    expect(isSuccessResult(result)).toBe(true)
    if (!isSuccessResult(result)) return
    expect(result.value.mimeType).toBe('image/png')
    expect(result.value.metadataInjected).toBe(true)
    expect(decoder.decode(result.value.bytes)).toContain('Alice (@alice)')
  })

  it('skips metadata injection when embedMetadata is disabled while still validating magic bytes', async () => {
    const png = makeValidPng()
    const fetchFn: FetchLike = async () => makeResponse(png)
    const pipeline = new MediaPipeline({ fetchFn, warn: jest.fn() })

    const result = await pipeline.process({
      url: 'https://pbs.twimg.com/media/a?format=png&name=orig',
      mediaType: 'image',
      metadata: sampleMetadata,
      embedMetadata: false,
    })

    expect(isSuccessResult(result)).toBe(true)
    if (!isSuccessResult(result)) return
    expect(result.value.metadataInjected).toBe(false)
    expect(result.value.bytes).toEqual(png)
  })

  it('gracefully falls back to verified raw bytes when container metadata injection fails', async () => {
    // Valid PNG magic header, but missing IEND chunk so PNG metadata injection rejects it
    const brokenBodyPng = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x01,
    ])
    const warn = jest.fn()
    const fetchFn: FetchLike = async () => makeResponse(brokenBodyPng)
    const pipeline = new MediaPipeline({ fetchFn, warn })

    const result = await pipeline.process({
      url: 'https://pbs.twimg.com/media/odd.png',
      mediaType: 'image',
      metadata: sampleMetadata,
      embedMetadata: true,
    })

    expect(isSuccessResult(result)).toBe(true)
    if (!isSuccessResult(result)) return
    expect(result.value.metadataInjected).toBe(false)
    expect(result.value.bytes).toEqual(brokenBodyPng)
    expect(warn).toHaveBeenCalled()
  })

  it.each([
    {
      name: '0-byte response',
      payload: new Uint8Array(0),
      expectedError: EmptyMediaError,
    },
    {
      name: '200 OK HTML error page',
      payload: encoder.encode('<!DOCTYPE html><html>Error</html>'),
      expectedError: InvalidMediaSignatureError,
    },
  ])('rejects $name before write', async ({ payload, expectedError }) => {
    const fetchFn: FetchLike = async () => makeResponse(payload, 200)
    const pipeline = new MediaPipeline({ fetchFn, warn: jest.fn() })

    const result = await pipeline.process({
      url: 'https://pbs.twimg.com/media/err.jpg',
      mediaType: 'image',
      metadata: sampleMetadata,
      embedMetadata: true,
    })

    expect(isErrorResult(result)).toBe(true)
    if (isErrorResult(result)) {
      expect(result.error).toBeInstanceOf(expectedError)
    }
  })

  it('falls back to progressive MP4 if higher-bitrate HLS remux fails', async () => {
    const mp4Url = 'https://video.twimg.com/vid/720p.mp4'
    const hlsUrl = 'https://video.twimg.com/pl/master.m3u8'
    // Minimal valid MP4 header (ftyp + moovless so metadata falls back safely)
    const validMp4 = new Uint8Array([
      0x00, 0x00, 0x00, 0x10, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
      0x00, 0x00, 0x00, 0x00,
    ])

    const fetchFn: FetchLike = async url => {
      if (url === hlsUrl) {
        return makeResponse(
          encoder.encode(
            '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=5000000\nbroken.m3u8'
          )
        )
      }
      if (url === mp4Url) return makeResponse(validMp4)
      return makeResponse(new Uint8Array(0), 500)
    }

    const hlsDownloader = new HlsDownloader({
      fetchFn,
      maxRetries: 1,
      retryDelayMs: 0,
    })
    const warn = jest.fn()
    const pipeline = new MediaPipeline({ fetchFn, hlsDownloader, warn })

    const result = await pipeline.process({
      url: mp4Url,
      mediaType: 'video',
      hlsUrl,
      mp4Bitrate: 2000000,
      metadata: sampleMetadata,
      embedMetadata: false,
    })

    expect(isSuccessResult(result)).toBe(true)
    if (!isSuccessResult(result)) return
    expect(result.value.remuxedFromHls).toBe(false)
    expect(result.value.bytes).toEqual(validMp4)
    expect(warn).toHaveBeenCalled()
  })
})
