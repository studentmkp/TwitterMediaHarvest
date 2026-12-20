import { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { isErrorResult, isSuccessResult } from '#utils/result'
import { injectMp4Metadata } from './mp4Metadata'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const makeBox = (fourCC: string, ...payloads: Uint8Array[]): Uint8Array => {
  const payloadSize = payloads.reduce((s, p) => s + p.length, 0)
  const total = 8 + payloadSize
  const box = new Uint8Array(total)
  const view = new DataView(box.buffer)
  view.setUint32(0, total, false)
  for (let i = 0; i < 4; i++) box[4 + i] = fourCC.charCodeAt(i) & 0xff
  let pos = 8
  for (const p of payloads) {
    box.set(p, pos)
    pos += p.length
  }
  return box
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

const makeStco = (offsets: number[]): Uint8Array => {
  const payload = new Uint8Array(8 + offsets.length * 4)
  const view = new DataView(payload.buffer)
  view.setUint32(4, offsets.length, false)
  offsets.forEach((off, i) => view.setUint32(8 + i * 4, off, false))
  return makeBox('stco', payload)
}

const makeCo64 = (offsets: bigint[]): Uint8Array => {
  const payload = new Uint8Array(8 + offsets.length * 8)
  const view = new DataView(payload.buffer)
  view.setUint32(4, offsets.length, false)
  offsets.forEach((off, i) => {
    view.setUint32(8 + i * 8, Number((off >> 32n) & 0xffffffffn), false)
    view.setUint32(8 + i * 8 + 4, Number(off & 0xffffffffn), false)
  })
  return makeBox('co64', payload)
}

const readStcoOffsets = (mp4: Uint8Array): number[] => {
  // Scan for 'stco' fourCC in test fixture
  for (let i = 4; i <= mp4.length - 12; i++) {
    if (
      mp4[i] === 0x73 &&
      mp4[i + 1] === 0x74 &&
      mp4[i + 2] === 0x63 &&
      mp4[i + 3] === 0x6f
    ) {
      const view = new DataView(mp4.buffer, mp4.byteOffset, mp4.byteLength)
      const count = view.getUint32(i + 8, false)
      const result: number[] = []
      for (let j = 0; j < count; j++) {
        result.push(view.getUint32(i + 12 + j * 4, false))
      }
      return result
    }
  }
  return []
}

const readCo64Offsets = (mp4: Uint8Array): bigint[] => {
  for (let i = 4; i <= mp4.length - 12; i++) {
    if (
      mp4[i] === 0x63 &&
      mp4[i + 1] === 0x6f &&
      mp4[i + 2] === 0x36 &&
      mp4[i + 3] === 0x34
    ) {
      const view = new DataView(mp4.buffer, mp4.byteOffset, mp4.byteLength)
      const count = view.getUint32(i + 8, false)
      const result: bigint[] = []
      for (let j = 0; j < count; j++) {
        const hi = BigInt(view.getUint32(i + 12 + j * 8, false))
        const lo = BigInt(view.getUint32(i + 12 + j * 8 + 4, false))
        result.push((hi << 32n) | lo)
      }
      return result
    }
  }
  return []
}

const findMdatPayloadOffset = (mp4: Uint8Array): number => {
  const view = new DataView(mp4.buffer, mp4.byteOffset, mp4.byteLength)
  let pos = 0
  while (pos + 8 <= mp4.length) {
    const size = view.getUint32(pos, false)
    const type = decoder.decode(mp4.subarray(pos + 4, pos + 8))
    if (type === 'mdat') return pos + 8
    pos += size
  }
  return -1
}

const sampleMetadata = MediaMetadata.create({
  creator: 'Charlie (@charlie)',
  sourceUrl: 'https://x.com/charlie/status/777',
  description: 'Awesome clip',
  altText: 'A dancing robot',
  hashtags: ['video', 'robot'],
  createdAt: new Date('2026-08-10T18:30:00Z'),
})

describe('injectMp4Metadata', () => {
  const ftyp = makeBox('ftyp', encoder.encode('isom\x00\x00\x02\x00isommp41'))
  const mdatPayload = new Uint8Array([
    0xde, 0xad, 0xbe, 0xef, 0x01, 0x02, 0x03, 0x04,
  ])
  const mdat = makeBox('mdat', mdatPayload)

  it('injects ilst atoms + XMP uuid and shifts stco offsets in faststart MP4 (moov before mdat)', () => {
    const dummyMoov = makeBox(
      'moov',
      makeBox(
        'trak',
        makeBox('mdia', makeBox('minf', makeBox('stbl', makeStco([0]))))
      )
    )
    const initialMdatDataOffset = ftyp.length + dummyMoov.length + 8
    const moov = makeBox(
      'moov',
      makeBox(
        'trak',
        makeBox(
          'mdia',
          makeBox('minf', makeBox('stbl', makeStco([initialMdatDataOffset])))
        )
      )
    )
    const input = concat(ftyp, moov, mdat)

    const result = injectMp4Metadata(input, sampleMetadata)

    expect(isSuccessResult(result)).toBe(true)
    if (!isSuccessResult(result)) return

    const out = result.value
    const newMdatDataOffset = findMdatPayloadOffset(out)
    const updatedOffsets = readStcoOffsets(out)

    expect(updatedOffsets).toEqual([newMdatDataOffset])
    expect(
      out.subarray(newMdatDataOffset, newMdatDataOffset + mdatPayload.length)
    ).toEqual(mdatPayload)

    const asText = decoder.decode(out)
    expect(asText).toContain('Charlie (@charlie)')
    expect(asText).toContain('https://x.com/charlie/status/777')
    expect(asText).toContain('Awesome clip')
    expect(asText).toContain('video, robot')
    expect(asText).toContain('2026-08-10T18:30:00Z')
    expect(asText).toContain('<?xpacket')
  })

  it('preserves stco offsets when mdat precedes moov', () => {
    const mdatDataOffset = ftyp.length + 8
    const moov = makeBox(
      'moov',
      makeBox(
        'trak',
        makeBox(
          'mdia',
          makeBox('minf', makeBox('stbl', makeStco([mdatDataOffset])))
        )
      )
    )
    const input = concat(ftyp, mdat, moov)

    const result = injectMp4Metadata(input, sampleMetadata)

    expect(isSuccessResult(result)).toBe(true)
    if (!isSuccessResult(result)) return

    expect(readStcoOffsets(result.value)).toEqual([mdatDataOffset])
  })

  it('shifts co64 64-bit offsets when moov precedes mdat', () => {
    const dummyMoov = makeBox(
      'moov',
      makeBox(
        'trak',
        makeBox('mdia', makeBox('minf', makeBox('stbl', makeCo64([0n]))))
      )
    )
    const initialMdatDataOffset = BigInt(ftyp.length + dummyMoov.length + 8)
    const moov = makeBox(
      'moov',
      makeBox(
        'trak',
        makeBox(
          'mdia',
          makeBox('minf', makeBox('stbl', makeCo64([initialMdatDataOffset])))
        )
      )
    )
    const input = concat(ftyp, moov, mdat)

    const result = injectMp4Metadata(input, sampleMetadata)

    expect(isSuccessResult(result)).toBe(true)
    if (!isSuccessResult(result)) return

    const newMdatDataOffset = BigInt(findMdatPayloadOffset(result.value))
    expect(readCo64Offsets(result.value)).toEqual([newMdatDataOffset])
  })

  it.each([
    { name: 'non-MP4 bytes', bytes: encoder.encode('not mp4') },
    { name: 'MP4 missing moov box', bytes: concat(ftyp, mdat) },
    {
      name: 'truncated box header',
      bytes: concat(ftyp, new Uint8Array([0, 0, 0])),
    },
  ])('returns error for invalid input: $name', ({ bytes }) => {
    const result = injectMp4Metadata(bytes, sampleMetadata)
    expect(isErrorResult(result)).toBe(true)
  })
})
