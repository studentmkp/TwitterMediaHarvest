import { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { isErrorResult, isSuccessResult } from '#utils/result'
import { injectJpegMetadata } from './jpegMetadata'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const makeSegment = (marker: number, payload: Uint8Array): Uint8Array => {
  const len = payload.length + 2
  const seg = new Uint8Array(2 + len)
  seg[0] = 0xff
  seg[1] = marker
  seg[2] = (len >> 8) & 0xff
  seg[3] = len & 0xff
  seg.set(payload, 4)
  return seg
}

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, p) => sum + p.length, 0)
  const out = new Uint8Array(total)
  let pos = 0
  for (const part of parts) {
    out.set(part, pos)
    pos += part.length
  }
  return out
}

const SOI = new Uint8Array([0xff, 0xd8])
const APP0_JFIF = makeSegment(
  0xe0,
  new Uint8Array([
    0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01,
    0x00, 0x00,
  ])
)
const DQT = makeSegment(0xdb, new Uint8Array([0x00, 0x10, 0x11, 0x12]))
const SOS_AND_EOI = new Uint8Array([
  0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xaa, 0xbb, 0xcc,
  0xff, 0xd9,
])

const sampleMetadata = MediaMetadata.create({
  creator: 'Alice (@alice)',
  sourceUrl: 'https://x.com/alice/status/123',
  description: 'Sunset photo',
  altText: 'Orange sky',
  hashtags: ['sunset', 'photo'],
  createdAt: new Date('2026-06-15T14:20:30Z'),
})

describe('injectJpegMetadata', () => {
  it.each([
    {
      name: 'minimal JFIF JPEG without existing EXIF or XMP',
      input: concat(SOI, APP0_JFIF, DQT, SOS_AND_EOI),
      expectExifInjected: true,
    },
    {
      name: 'JPEG with existing EXIF APP1 (preserves existing EXIF)',
      input: concat(
        SOI,
        APP0_JFIF,
        makeSegment(0xe1, encoder.encode('Exif\0\0EXISTING_EXIF')),
        DQT,
        SOS_AND_EOI
      ),
      expectExifInjected: false,
    },
    {
      name: 'JPEG with existing XMP APP1 (replaces old XMP cleanly)',
      input: concat(
        SOI,
        APP0_JFIF,
        makeSegment(
          0xe1,
          encoder.encode('http://ns.adobe.com/xap/1.0/\0<old-xmp/>')
        ),
        DQT,
        SOS_AND_EOI
      ),
      expectExifInjected: true,
    },
  ])(
    'injects XMP metadata without modifying scan bytes for $name',
    ({ input, expectExifInjected }) => {
      const result = injectJpegMetadata(input, sampleMetadata)

      expect(isSuccessResult(result)).toBe(true)
      if (!isSuccessResult(result)) return

      const output = result.value
      expect(output[0]).toBe(0xff)
      expect(output[1]).toBe(0xd8)

      // Scan data (SOS..EOI) must be preserved byte-for-byte at the end
      expect(output.subarray(output.length - SOS_AND_EOI.length)).toEqual(
        SOS_AND_EOI
      )

      const asText = decoder.decode(output)
      expect(asText).toContain('http://ns.adobe.com/xap/1.0/\0')
      expect(asText).toContain('Alice (@alice)')
      expect(asText).toContain('https://x.com/alice/status/123')
      expect(asText).toContain('Sunset photo')
      expect(asText).toContain('Orange sky')
      expect(asText).toContain('<rdf:li>sunset</rdf:li>')
      expect(asText).toContain('2026-06-15T14:20:30Z')
      expect(asText).not.toContain('<old-xmp/>')

      if (expectExifInjected) {
        expect(asText).toContain('Exif\0\0')
        expect(asText).toContain('2026:06:15 14:20:30')
      } else {
        expect(asText).toContain('EXISTING_EXIF')
      }
    }
  )

  it.each([
    { name: 'non-JPEG bytes', bytes: encoder.encode('not a jpeg') },
    {
      name: 'truncated segment length',
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x50, 0x01]),
    },
    { name: 'missing SOS/EOI', bytes: concat(SOI, APP0_JFIF) },
  ])('returns error for malformed input: $name', ({ bytes }) => {
    const result = injectJpegMetadata(bytes, sampleMetadata)
    expect(isErrorResult(result)).toBe(true)
  })
})
