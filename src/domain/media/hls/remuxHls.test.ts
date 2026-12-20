import { detectMediaFormat } from '#domain/media/magicBytes'
import { injectMp4Metadata } from '#domain/media/metadata/mp4Metadata'
import { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { isErrorResult, isSuccessResult } from '#utils/result'
import { demuxFmp4Stream } from './fmp4Demuxer'
import { muxMp4 } from './mp4Muxer'
import { remuxHlsToMp4 } from './remuxHls'

const encoder = new TextEncoder()

const writeU32 = (b: Uint8Array, o: number, v: number) => {
  b[o] = (v >>> 24) & 0xff
  b[o + 1] = (v >>> 16) & 0xff
  b[o + 2] = (v >>> 8) & 0xff
  b[o + 3] = v & 0xff
}

const makeBox = (type: string, ...payloads: Uint8Array[]): Uint8Array => {
  const payloadSize = payloads.reduce((s, p) => s + p.length, 0)
  const box = new Uint8Array(8 + payloadSize)
  writeU32(box, 0, 8 + payloadSize)
  for (let i = 0; i < 4; i++) box[4 + i] = type.charCodeAt(i) & 0xff
  let pos = 8
  for (const p of payloads) {
    box.set(p, pos)
    pos += p.length
  }
  return box
}

const makeFullBox = (
  type: string,
  version: number,
  flags: number,
  ...payloads: Uint8Array[]
): Uint8Array => {
  const vf = new Uint8Array([
    version,
    (flags >>> 16) & 0xff,
    (flags >>> 8) & 0xff,
    flags & 0xff,
  ])
  return makeBox(type, vf, ...payloads)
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

const makeMinimalFmp4Init = (
  trackId: number,
  handlerType: 'vide' | 'soun',
  timescale: number
): Uint8Array => {
  const tkhdBody = new Uint8Array(80)
  writeU32(tkhdBody, 8, trackId)
  if (handlerType === 'vide') {
    writeU32(tkhdBody, 72, 640 << 16)
    writeU32(tkhdBody, 76, 360 << 16)
  }
  const mdhdBody = new Uint8Array(20)
  writeU32(mdhdBody, 8, timescale)

  const hdlrBody = new Uint8Array(24)
  hdlrBody.set(encoder.encode(handlerType), 4)

  const sampleEntry =
    handlerType === 'vide'
      ? makeBox('avc1', new Uint8Array(78))
      : (() => {
          const h = new Uint8Array(28)
          h[17] = 2 // 2 channels
          writeU32(h, 24, 48000 << 16)
          return makeBox('mp4a', h)
        })()

  const stsdCount = new Uint8Array([0, 0, 0, 1])
  const stsd = makeFullBox('stsd', 0, 0, stsdCount, sampleEntry)
  const stbl = makeBox('stbl', stsd)
  const minf = makeBox('minf', stbl)
  const mdia = makeBox(
    'mdia',
    makeFullBox('mdhd', 0, 0, mdhdBody),
    makeFullBox('hdlr', 0, 0, hdlrBody),
    minf
  )
  const trak = makeBox('trak', makeFullBox('tkhd', 0, 3, tkhdBody), mdia)

  const trexBody = new Uint8Array(20)
  writeU32(trexBody, 0, trackId)
  writeU32(trexBody, 8, handlerType === 'vide' ? 3000 : 1024)
  const mvex = makeBox('mvex', makeFullBox('trex', 0, 0, trexBody))

  return concat(
    makeBox('ftyp', encoder.encode('isom\x00\x00\x02\x00isom')),
    makeBox('moov', trak, mvex)
  )
}

const makeFmp4Segment = (
  trackId: number,
  samples: Uint8Array[],
  duration: number
): Uint8Array => {
  const tfhdBody = new Uint8Array(4)
  writeU32(tfhdBody, 0, trackId)

  // trun with flags: data_offset(0x01) + duration(0x100) + size(0x200)
  const trunFlags = 0x000301
  const trunBody = new Uint8Array(8 + samples.length * 8)
  writeU32(trunBody, 0, samples.length)
  // placeholder data_offset at offset 4; patched after measuring moof
  samples.forEach((s, idx) => {
    writeU32(trunBody, 8 + idx * 8, duration)
    writeU32(trunBody, 12 + idx * 8, s.length)
  })

  const buildMoof = (dataOffset: number) => {
    writeU32(trunBody, 4, dataOffset)
    const traf = makeBox(
      'traf',
      makeFullBox('tfhd', 0, 0, tfhdBody),
      makeFullBox('trun', 0, trunFlags, trunBody)
    )
    return makeBox('moof', traf)
  }

  const moofSize = buildMoof(0).length
  const moof = buildMoof(moofSize + 8)
  const mdat = makeBox('mdat', ...samples)
  return concat(moof, mdat)
}

describe('fmp4Demuxer, mp4Muxer, and remuxHlsToMp4', () => {
  it('demuxes separate fMP4 video and audio streams and remuxes them into a valid MP4 compatible with metadata injection', () => {
    const videoInit = makeMinimalFmp4Init(1, 'vide', 90000)
    const videoSeg = makeFmp4Segment(
      1,
      [
        new Uint8Array([0x00, 0x00, 0x00, 0x02, 0x65, 0x88]),
        new Uint8Array([0x00, 0x00, 0x00, 0x02, 0x41, 0x9a]),
      ],
      3000
    )

    const audioInit = makeMinimalFmp4Init(1, 'soun', 48000)
    const audioSeg = makeFmp4Segment(
      1,
      [new Uint8Array([0x21, 0x10, 0x04]), new Uint8Array([0x21, 0x10, 0x05])],
      1024
    )

    const demuxedVideo = demuxFmp4Stream(videoInit, [videoSeg])
    expect(isSuccessResult(demuxedVideo)).toBe(true)
    if (isSuccessResult(demuxedVideo)) {
      expect(demuxedVideo.value.video?.width).toBe(640)
      expect(demuxedVideo.value.video?.height).toBe(360)
      expect(demuxedVideo.value.video?.samples).toHaveLength(2)
    }

    const remuxed = remuxHlsToMp4({
      primary: { initSegment: videoInit, segments: [videoSeg] },
      audio: { initSegment: audioInit, segments: [audioSeg] },
    })

    expect(isSuccessResult(remuxed)).toBe(true)
    if (!isSuccessResult(remuxed)) return

    expect(detectMediaFormat(remuxed.value)).toBe('mp4')

    // Verify remuxed MP4 accepts metadata injection cleanly
    const withMeta = injectMp4Metadata(
      remuxed.value,
      MediaMetadata.create({
        creator: '@hls_user',
        sourceUrl: 'https://x.com/hls_user/status/888',
        description: 'Remuxed HLS video',
        hashtags: ['hls'],
        createdAt: new Date('2026-09-01T00:00:00Z'),
      })
    )
    expect(isSuccessResult(withMeta)).toBe(true)
  })

  it('rejects empty tracks in muxMp4', () => {
    expect(isErrorResult(muxMp4({}))).toBe(true)
  })
})
