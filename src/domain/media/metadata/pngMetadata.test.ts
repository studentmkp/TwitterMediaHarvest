import { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { isErrorResult, isSuccessResult } from '#utils/result'
import { crc32 } from './crc32'
import { injectPngMetadata } from './pngMetadata'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const makeChunk = (type: string, data: Uint8Array): Uint8Array => {
  const typeBytes = encoder.encode(type)
  const chunk = new Uint8Array(12 + data.length)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, data.length, false)
  chunk.set(typeBytes, 4)
  chunk.set(data, 8)
  view.setUint32(8 + data.length, crc32(typeBytes, data), false)
  return chunk
}

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let pos = 0
  for (const p of parts) {
    out.set(p, pos)
    pos += p.length
  }
  return out
}

const IHDR = makeChunk('IHDR', new Uint8Array(13))
const IDAT_DATA = new Uint8Array([
  0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05,
])
const IDAT = makeChunk('IDAT', IDAT_DATA)
const IEND = makeChunk('IEND', new Uint8Array(0))

const sampleMetadata = MediaMetadata.create({
  creator: 'Bob (@bob)',
  sourceUrl: 'https://x.com/bob/status/999',
  description: 'Pixel art',
  altText: '8-bit castle',
  hashtags: ['pixelart'],
  createdAt: new Date('2026-07-04T00:00:00Z'),
})

describe('injectPngMetadata', () => {
  it.each([
    {
      name: 'standard PNG without existing iTXt',
      input: concat(PNG_SIG, IHDR, IDAT, IEND),
    },
    {
      name: 'PNG with existing XMP iTXt (replaces cleanly)',
      input: concat(
        PNG_SIG,
        IHDR,
        makeChunk(
          'iTXt',
          encoder.encode('XML:com.adobe.xmp\0\0\0\0\0<old-xmp/>')
        ),
        IDAT,
        IEND
      ),
    },
  ])(
    'injects valid iTXt XMP chunk with intact IDAT and CRC for $name',
    ({ input }) => {
      const result = injectPngMetadata(input, sampleMetadata)

      expect(isSuccessResult(result)).toBe(true)
      if (!isSuccessResult(result)) return

      const out = result.value
      const chunks: { type: string; data: Uint8Array; crcValid: boolean }[] = []
      let pos = 8
      const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
      while (pos < out.length) {
        const len = view.getUint32(pos, false)
        const type = decoder.decode(out.subarray(pos + 4, pos + 8))
        const data = out.subarray(pos + 8, pos + 8 + len)
        const storedCrc = view.getUint32(pos + 8 + len, false)
        const computedCrc = crc32(out.subarray(pos + 4, pos + 8 + len))
        chunks.push({ type, data, crcValid: storedCrc === computedCrc })
        pos += 12 + len
      }

      expect(chunks.map(c => c.type)).toEqual(['IHDR', 'iTXt', 'IDAT', 'IEND'])
      expect(chunks.every(c => c.crcValid)).toBe(true)
      expect(chunks[2].data).toEqual(IDAT_DATA)

      const itxtText = decoder.decode(chunks[1].data)
      expect(itxtText.startsWith('XML:com.adobe.xmp\0\0\0\0\0')).toBe(true)
      expect(itxtText).toContain('Bob (@bob)')
      expect(itxtText).toContain('https://x.com/bob/status/999')
      expect(itxtText).toContain('8-bit castle')
      expect(itxtText).not.toContain('<old-xmp/>')
    }
  )

  it.each([
    { name: 'invalid PNG signature', bytes: encoder.encode('not a png') },
    { name: 'missing IEND', bytes: concat(PNG_SIG, IHDR, IDAT) },
    { name: 'truncated chunk', bytes: concat(PNG_SIG, IHDR.subarray(0, 10)) },
  ])('returns error for malformed input: $name', ({ bytes }) => {
    const result = injectPngMetadata(bytes, sampleMetadata)
    expect(isErrorResult(result)).toBe(true)
  })
})
