/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { toErrorResult, toSuccessResult } from '#utils/result'
import type {
  AudioTrackData,
  DemuxedTracks,
  MediaSample,
  VideoTrackData,
} from './types'

const MOVIE_TIMESCALE = 1000
const IDENTITY_MATRIX = new Uint8Array([
  0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x40, 0x00, 0x00, 0x00,
])

const textEncoder = new TextEncoder()

const writeUint16BE = (b: Uint8Array, o: number, v: number): void => {
  b[o] = (v >>> 8) & 0xff
  b[o + 1] = v & 0xff
}

const writeUint32BE = (b: Uint8Array, o: number, v: number): void => {
  b[o] = (v >>> 24) & 0xff
  b[o + 1] = (v >>> 16) & 0xff
  b[o + 2] = (v >>> 8) & 0xff
  b[o + 3] = v & 0xff
}

const writeInt32BE = (b: Uint8Array, o: number, v: number): void => {
  writeUint32BE(b, o, v >>> 0)
}

const writeUint64BE = (b: Uint8Array, o: number, v: bigint): void => {
  writeUint32BE(b, o, Number((v >> 32n) & 0xffffffffn))
  writeUint32BE(b, o + 4, Number(v & 0xffffffffn))
}

const fourCC = (name: string): Uint8Array => {
  const out = new Uint8Array(4)
  for (let i = 0; i < 4; i++) out[i] = name.charCodeAt(i) & 0xff
  return out
}

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, p) => sum + p.byteLength, 0)
  const out = new Uint8Array(total)
  let pos = 0
  for (const part of parts) {
    out.set(part, pos)
    pos += part.byteLength
  }
  return out
}

const makeBox = (type: string, ...payloads: Uint8Array[]): Uint8Array => {
  const payloadSize = payloads.reduce((sum, p) => sum + p.byteLength, 0)
  const total = 8 + payloadSize
  const box = new Uint8Array(total)
  writeUint32BE(box, 0, total)
  box.set(fourCC(type), 4)
  let pos = 8
  for (const p of payloads) {
    box.set(p, pos)
    pos += p.byteLength
  }
  return box
}

const makeFullBox = (
  type: string,
  version: number,
  flags: number,
  ...payloads: Uint8Array[]
): Uint8Array => {
  const vf = new Uint8Array(4)
  vf[0] = version & 0xff
  vf[1] = (flags >>> 16) & 0xff
  vf[2] = (flags >>> 8) & 0xff
  vf[3] = flags & 0xff
  return makeBox(type, vf, ...payloads)
}

const makeFtyp = (): Uint8Array =>
  makeBox(
    'ftyp',
    fourCC('isom'),
    new Uint8Array([0x00, 0x00, 0x02, 0x00]),
    fourCC('isom'),
    fourCC('iso2'),
    fourCC('avc1'),
    fourCC('mp41')
  )

const makeMvhd = (durationMs: number, nextTrackId: number): Uint8Array => {
  const body = new Uint8Array(96)
  writeUint32BE(body, 8, MOVIE_TIMESCALE)
  writeUint32BE(body, 12, Math.max(0, Math.round(durationMs)))
  writeUint32BE(body, 16, 0x00010000) // rate = 1.0
  writeUint16BE(body, 20, 0x0100) // volume = 1.0
  body.set(IDENTITY_MATRIX, 32)
  writeUint32BE(body, 92, nextTrackId)
  return makeFullBox('mvhd', 0, 0, body)
}

const makeTkhd = (
  trackId: number,
  durationMs: number,
  width: number,
  height: number,
  isAudio: boolean
): Uint8Array => {
  const body = new Uint8Array(80)
  writeUint32BE(body, 8, trackId)
  writeUint32BE(body, 16, Math.max(0, Math.round(durationMs)))
  writeUint16BE(body, 32, isAudio ? 0x0100 : 0x0000) // volume
  body.set(IDENTITY_MATRIX, 36)
  writeUint32BE(body, 72, (width & 0xffff) << 16)
  writeUint32BE(body, 76, (height & 0xffff) << 16)
  return makeFullBox('tkhd', 0, 0x000003, body)
}

const makeMdhd = (timescale: number, duration: number): Uint8Array => {
  const body = new Uint8Array(20)
  writeUint32BE(body, 8, timescale)
  writeUint32BE(body, 12, Math.max(0, Math.round(duration)))
  writeUint16BE(body, 16, 0x55c4) // language = 'und'
  return makeFullBox('mdhd', 0, 0, body)
}

const makeHdlr = (handlerType: 'vide' | 'soun', name: string): Uint8Array => {
  const nameBytes = textEncoder.encode(name + '\0')
  const body = new Uint8Array(20 + nameBytes.length)
  body.set(fourCC(handlerType), 4)
  body.set(nameBytes, 20)
  return makeFullBox('hdlr', 0, 0, body)
}

const makeDinf = (): Uint8Array => {
  const urlBox = makeFullBox('url ', 0, 0x000001)
  const entryCount = new Uint8Array(4)
  writeUint32BE(entryCount, 0, 1)
  const dref = makeFullBox('dref', 0, 0, entryCount, urlBox)
  return makeBox('dinf', dref)
}

const makeAvcC = (spsList: Uint8Array[], ppsList: Uint8Array[]): Uint8Array => {
  const sps = spsList[0]
  const profileIdc = sps[1] ?? 0x64
  const profileCompat = sps[2] ?? 0x00
  const levelIdc = sps[3] ?? 0x1f

  const parts: Uint8Array[] = [
    new Uint8Array([
      0x01, // configurationVersion
      profileIdc,
      profileCompat,
      levelIdc,
      0xff, // lengthSizeMinusOne = 3 (4-byte NALU lengths)
      0xe0 | (spsList.length & 0x1f),
    ]),
  ]

  for (const s of spsList) {
    const lenBuf = new Uint8Array(2)
    writeUint16BE(lenBuf, 0, s.byteLength)
    parts.push(lenBuf, s)
  }

  parts.push(new Uint8Array([ppsList.length & 0xff]))
  for (const p of ppsList) {
    const lenBuf = new Uint8Array(2)
    writeUint16BE(lenBuf, 0, p.byteLength)
    parts.push(lenBuf, p)
  }

  return makeBox('avcC', ...parts)
}

const makeAvc1SampleEntry = (track: VideoTrackData): Uint8Array => {
  if (track.sampleEntryBox) return track.sampleEntryBox
  const header = new Uint8Array(78)
  writeUint16BE(header, 6, 1) // data_reference_index = 1
  writeUint16BE(header, 24, track.width)
  writeUint16BE(header, 26, track.height)
  writeUint32BE(header, 28, 0x00480000) // horizresolution 72 dpi
  writeUint32BE(header, 32, 0x00480000) // vertresolution 72 dpi
  writeUint16BE(header, 40, 1) // frame_count = 1
  writeUint16BE(header, 74, 0x0018) // depth = 24
  writeUint16BE(header, 76, 0xffff) // pre_defined = -1

  const avcC = makeAvcC(track.sps ?? [], track.pps ?? [])
  return makeBox('avc1', header, avcC)
}

const makeEsds = (audioSpecificConfig: Uint8Array): Uint8Array => {
  const ascLen = audioSpecificConfig.byteLength
  // DecoderSpecificInfo (tag 0x05)
  const dsi = concat(new Uint8Array([0x05, ascLen]), audioSpecificConfig)
  // DecoderConfigDescriptor (tag 0x04): objectTypeIndication=0x40 (AAC), streamType=0x15 (audio), bufferSize=0, maxBitrate=128000, avgBitrate=128000
  const dcdBody = concat(
    new Uint8Array([
      0x40, 0x15, 0x00, 0x00, 0x00, 0x00, 0x01, 0xf4, 0x00, 0x00, 0x01, 0xf4,
      0x00,
    ]),
    dsi
  )
  const dcd = concat(new Uint8Array([0x04, dcdBody.byteLength]), dcdBody)
  // SLConfigDescriptor (tag 0x06): predefined = 2
  const sl = new Uint8Array([0x06, 0x01, 0x02])
  // ES_Descriptor (tag 0x03): ES_ID=1, flags=0
  const esdBody = concat(new Uint8Array([0x00, 0x01, 0x00]), dcd, sl)
  const esd = concat(new Uint8Array([0x03, esdBody.byteLength]), esdBody)

  return makeFullBox('esds', 0, 0, esd)
}

const makeMp4aSampleEntry = (track: AudioTrackData): Uint8Array => {
  if (track.sampleEntryBox) return track.sampleEntryBox
  const header = new Uint8Array(28)
  writeUint16BE(header, 6, 1) // data_reference_index = 1
  writeUint16BE(header, 16, track.channelCount)
  writeUint16BE(header, 18, 16) // sampleSize = 16 bits
  writeUint32BE(header, 24, (track.sampleRate & 0xffff) << 16)

  const esds = makeEsds(
    track.audioSpecificConfig ?? new Uint8Array([0x12, 0x10])
  )
  return makeBox('mp4a', header, esds)
}

const makeStsd = (sampleEntry: Uint8Array): Uint8Array => {
  const count = new Uint8Array(4)
  writeUint32BE(count, 0, 1)
  return makeFullBox('stsd', 0, 0, count, sampleEntry)
}

const makeStts = (samples: MediaSample[]): Uint8Array => {
  const runs: { count: number; delta: number }[] = []
  for (const s of samples) {
    const delta = Math.max(1, Math.round(s.duration))
    const last = runs[runs.length - 1]
    if (last && last.delta === delta) {
      last.count++
    } else {
      runs.push({ count: 1, delta })
    }
  }

  const body = new Uint8Array(4 + runs.length * 8)
  writeUint32BE(body, 0, runs.length)
  runs.forEach((run, i) => {
    writeUint32BE(body, 4 + i * 8, run.count)
    writeUint32BE(body, 8 + i * 8, run.delta)
  })
  return makeFullBox('stts', 0, 0, body)
}

const makeCtts = (samples: MediaSample[]): Uint8Array | undefined => {
  if (!samples.some(s => s.cts !== 0)) return undefined
  const runs: { count: number; offset: number }[] = []
  for (const s of samples) {
    const offset = Math.round(s.cts)
    const last = runs[runs.length - 1]
    if (last && last.offset === offset) {
      last.count++
    } else {
      runs.push({ count: 1, offset })
    }
  }

  const body = new Uint8Array(4 + runs.length * 8)
  writeUint32BE(body, 0, runs.length)
  runs.forEach((run, i) => {
    writeUint32BE(body, 4 + i * 8, run.count)
    writeInt32BE(body, 8 + i * 8, run.offset)
  })
  // Version 1 uses signed int32 offsets
  return makeFullBox('ctts', 1, 0, body)
}

const makeStss = (samples: MediaSample[]): Uint8Array | undefined => {
  const keyIndices: number[] = []
  samples.forEach((s, idx) => {
    if (s.isKeyFrame) keyIndices.push(idx + 1)
  })
  if (keyIndices.length === 0 || keyIndices.length === samples.length) {
    return undefined
  }

  const body = new Uint8Array(4 + keyIndices.length * 4)
  writeUint32BE(body, 0, keyIndices.length)
  keyIndices.forEach((sampleNum, i) => {
    writeUint32BE(body, 4 + i * 4, sampleNum)
  })
  return makeFullBox('stss', 0, 0, body)
}

const makeStsc = (sampleCount: number): Uint8Array => {
  // Single chunk holding all samples of this track
  const body = new Uint8Array(16)
  writeUint32BE(body, 0, 1) // entry_count = 1
  writeUint32BE(body, 4, 1) // first_chunk = 1
  writeUint32BE(body, 8, sampleCount) // samples_per_chunk
  writeUint32BE(body, 12, 1) // sample_description_index = 1
  return makeFullBox('stsc', 0, 0, body)
}

const makeStsz = (samples: MediaSample[]): Uint8Array => {
  const body = new Uint8Array(8 + samples.length * 4)
  writeUint32BE(body, 0, 0) // variable sample sizes
  writeUint32BE(body, 4, samples.length)
  samples.forEach((s, i) => {
    writeUint32BE(body, 8 + i * 4, s.data.byteLength)
  })
  return makeFullBox('stsz', 0, 0, body)
}

const makeChunkOffsetBox = (offset: bigint, useCo64: boolean): Uint8Array => {
  if (useCo64) {
    const body = new Uint8Array(12)
    writeUint32BE(body, 0, 1)
    writeUint64BE(body, 4, offset)
    return makeFullBox('co64', 0, 0, body)
  }
  const body = new Uint8Array(8)
  writeUint32BE(body, 0, 1)
  writeUint32BE(body, 4, Number(offset))
  return makeFullBox('stco', 0, 0, body)
}

const sumDuration = (samples: MediaSample[]): number =>
  samples.reduce((sum, s) => sum + Math.max(1, Math.round(s.duration)), 0)

const buildVideoTrak = (
  trackId: number,
  track: VideoTrackData,
  chunkOffset: bigint,
  useCo64: boolean
): Uint8Array => {
  const trackDuration = sumDuration(track.samples)
  const durationMs = (trackDuration / track.timescale) * MOVIE_TIMESCALE

  const stblChildren: Uint8Array[] = [
    makeStsd(makeAvc1SampleEntry(track)),
    makeStts(track.samples),
  ]
  const ctts = makeCtts(track.samples)
  if (ctts) stblChildren.push(ctts)
  const stss = makeStss(track.samples)
  if (stss) stblChildren.push(stss)
  stblChildren.push(
    makeStsc(track.samples.length),
    makeStsz(track.samples),
    makeChunkOffsetBox(chunkOffset, useCo64)
  )

  const minf = makeBox(
    'minf',
    makeFullBox('vmhd', 0, 0x000001, new Uint8Array(8)),
    makeDinf(),
    makeBox('stbl', ...stblChildren)
  )
  const mdia = makeBox(
    'mdia',
    makeMdhd(track.timescale, trackDuration),
    makeHdlr('vide', 'VideoHandler'),
    minf
  )
  return makeBox(
    'trak',
    makeTkhd(trackId, durationMs, track.width, track.height, false),
    mdia
  )
}

const buildAudioTrak = (
  trackId: number,
  track: AudioTrackData,
  chunkOffset: bigint,
  useCo64: boolean
): Uint8Array => {
  const trackDuration = sumDuration(track.samples)
  const durationMs = (trackDuration / track.timescale) * MOVIE_TIMESCALE

  const stbl = makeBox(
    'stbl',
    makeStsd(makeMp4aSampleEntry(track)),
    makeStts(track.samples),
    makeStsc(track.samples.length),
    makeStsz(track.samples),
    makeChunkOffsetBox(chunkOffset, useCo64)
  )

  const minf = makeBox(
    'minf',
    makeFullBox('smhd', 0, 0, new Uint8Array(4)),
    makeDinf(),
    stbl
  )
  const mdia = makeBox(
    'mdia',
    makeMdhd(track.timescale, trackDuration),
    makeHdlr('soun', 'SoundHandler'),
    minf
  )
  return makeBox('trak', makeTkhd(trackId, durationMs, 0, 0, true), mdia)
}

export const muxMp4 = (tracks: DemuxedTracks): Result<Uint8Array, Error> => {
  const hasVideo = Boolean(tracks.video && tracks.video.samples.length > 0)
  const hasAudio = Boolean(tracks.audio && tracks.audio.samples.length > 0)

  if (!hasVideo && !hasAudio) {
    return toErrorResult(
      new Error('Cannot mux MP4: at least one non-empty track is required.')
    )
  }

  const videoBytesTotal = tracks.video
    ? tracks.video.samples.reduce((sum, s) => sum + s.data.byteLength, 0)
    : 0
  const audioBytesTotal = tracks.audio
    ? tracks.audio.samples.reduce((sum, s) => sum + s.data.byteLength, 0)
    : 0

  const videoDurationMs = tracks.video
    ? (sumDuration(tracks.video.samples) / tracks.video.timescale) *
      MOVIE_TIMESCALE
    : 0
  const audioDurationMs = tracks.audio
    ? (sumDuration(tracks.audio.samples) / tracks.audio.timescale) *
      MOVIE_TIMESCALE
    : 0
  const movieDurationMs = Math.max(videoDurationMs, audioDurationMs)

  const ftyp = makeFtyp()
  const totalMdatPayload = videoBytesTotal + audioBytesTotal
  const useCo64 = totalMdatPayload > 0xf0000000 // safe threshold near 4GB

  const buildMoov = (videoOffset: bigint, audioOffset: bigint): Uint8Array => {
    const traks: Uint8Array[] = []
    let nextTrackId = 1
    if (hasVideo && tracks.video) {
      traks.push(
        buildVideoTrak(nextTrackId++, tracks.video, videoOffset, useCo64)
      )
    }
    if (hasAudio && tracks.audio) {
      traks.push(
        buildAudioTrak(nextTrackId++, tracks.audio, audioOffset, useCo64)
      )
    }
    return makeBox('moov', makeMvhd(movieDurationMs, nextTrackId), ...traks)
  }

  // Pass 1: measure exact moov byte size
  const placeholderMoov = buildMoov(0n, 0n)
  const mdatHeaderSize = totalMdatPayload + 8 > 0xffffffff ? 16 : 8
  const mdatPayloadStart = BigInt(
    ftyp.byteLength + placeholderMoov.byteLength + mdatHeaderSize
  )

  const videoChunkOffset = mdatPayloadStart
  const audioChunkOffset = mdatPayloadStart + BigInt(videoBytesTotal)

  // Pass 2: rebuild moov with exact final chunk offsets
  const moov = buildMoov(videoChunkOffset, audioChunkOffset)

  const mdatHeader = new Uint8Array(mdatHeaderSize)
  if (mdatHeaderSize === 16) {
    writeUint32BE(mdatHeader, 0, 1)
    mdatHeader.set(fourCC('mdat'), 4)
    writeUint64BE(mdatHeader, 8, BigInt(totalMdatPayload + 16))
  } else {
    writeUint32BE(mdatHeader, 0, totalMdatPayload + 8)
    mdatHeader.set(fourCC('mdat'), 4)
  }

  const totalSize =
    ftyp.byteLength + moov.byteLength + mdatHeader.byteLength + totalMdatPayload
  const output = new Uint8Array(totalSize)
  let pos = 0
  output.set(ftyp, pos)
  pos += ftyp.byteLength
  output.set(moov, pos)
  pos += moov.byteLength
  output.set(mdatHeader, pos)
  pos += mdatHeader.byteLength

  if (hasVideo && tracks.video) {
    for (const s of tracks.video.samples) {
      output.set(s.data, pos)
      pos += s.data.byteLength
    }
  }
  if (hasAudio && tracks.audio) {
    for (const s of tracks.audio.samples) {
      output.set(s.data, pos)
      pos += s.data.byteLength
    }
  }

  return toSuccessResult(output)
}
