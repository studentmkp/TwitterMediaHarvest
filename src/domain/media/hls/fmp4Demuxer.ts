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

type Box = {
  type: string
  start: number
  headerSize: number
  end: number
}

const readUint16BE = (b: Uint8Array, o: number): number =>
  (b[o] << 8) | b[o + 1]

const readUint32BE = (b: Uint8Array, o: number): number =>
  ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0

const readInt32BE = (b: Uint8Array, o: number): number =>
  (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]

const readUint64BE = (b: Uint8Array, o: number): number =>
  readUint32BE(b, o) * 0x100000000 + readUint32BE(b, o + 4)

const readFourCC = (b: Uint8Array, o: number): string =>
  String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])

const parseBoxes = (bytes: Uint8Array, start: number, end: number): Box[] => {
  const boxes: Box[] = []
  let pos = start
  while (pos + 8 <= end) {
    const size32 = readUint32BE(bytes, pos)
    const type = readFourCC(bytes, pos + 4)
    let headerSize = 8
    let size: number
    if (size32 === 0) {
      size = end - pos
    } else if (size32 === 1 && pos + 16 <= end) {
      headerSize = 16
      size = readUint64BE(bytes, pos + 8)
    } else {
      size = size32
    }
    if (size < headerSize || pos + size > end) break
    boxes.push({ type, start: pos, headerSize, end: pos + size })
    pos += size
  }
  return boxes
}

const findBox = (
  bytes: Uint8Array,
  start: number,
  end: number,
  type: string
): Box | undefined => parseBoxes(bytes, start, end).find(b => b.type === type)

type InitTrackInfo = {
  trackId: number
  handlerType: 'vide' | 'soun'
  timescale: number
  width: number
  height: number
  sampleRate: number
  channelCount: number
  sampleEntryBox: Uint8Array
  defaultSampleDuration: number
  defaultSampleSize: number
  defaultSampleFlags: number
  samples: MediaSample[]
}

const parseInitSegment = (
  initBytes: Uint8Array
): Map<number, InitTrackInfo> => {
  const tracks = new Map<number, InitTrackInfo>()
  const moov = findBox(initBytes, 0, initBytes.length, 'moov')
  if (!moov) return tracks

  const moovChildren = parseBoxes(
    initBytes,
    moov.start + moov.headerSize,
    moov.end
  )

  // Parse mvex/trex defaults first
  const trexDefaults = new Map<
    number,
    { duration: number; size: number; flags: number }
  >()
  const mvex = moovChildren.find(b => b.type === 'mvex')
  if (mvex) {
    const mvexChildren = parseBoxes(
      initBytes,
      mvex.start + mvex.headerSize,
      mvex.end
    )
    for (const child of mvexChildren) {
      if (child.type !== 'trex') continue
      const p = child.start + child.headerSize
      if (p + 24 > child.end) continue
      const trackId = readUint32BE(initBytes, p + 4)
      trexDefaults.set(trackId, {
        duration: readUint32BE(initBytes, p + 12),
        size: readUint32BE(initBytes, p + 16),
        flags: readUint32BE(initBytes, p + 20),
      })
    }
  }

  for (const box of moovChildren) {
    if (box.type !== 'trak') continue
    const trakStart = box.start + box.headerSize
    const tkhd = findBox(initBytes, trakStart, box.end, 'tkhd')
    const mdia = findBox(initBytes, trakStart, box.end, 'mdia')
    if (!tkhd || !mdia) continue

    const tkhdP = tkhd.start + tkhd.headerSize
    const tkhdVersion = initBytes[tkhdP]
    const trackId =
      tkhdVersion === 1
        ? readUint32BE(initBytes, tkhdP + 20)
        : readUint32BE(initBytes, tkhdP + 12)
    const widthOffset = tkhdVersion === 1 ? tkhdP + 88 : tkhdP + 76
    const width =
      widthOffset + 8 <= tkhd.end
        ? readUint32BE(initBytes, widthOffset) >>> 16
        : 0
    const height =
      widthOffset + 8 <= tkhd.end
        ? readUint32BE(initBytes, widthOffset + 4) >>> 16
        : 0

    const mdiaStart = mdia.start + mdia.headerSize
    const mdhd = findBox(initBytes, mdiaStart, mdia.end, 'mdhd')
    const hdlr = findBox(initBytes, mdiaStart, mdia.end, 'hdlr')
    const minf = findBox(initBytes, mdiaStart, mdia.end, 'minf')
    if (!mdhd || !hdlr || !minf) continue

    const mdhdP = mdhd.start + mdhd.headerSize
    const mdhdVersion = initBytes[mdhdP]
    const timescale =
      mdhdVersion === 1
        ? readUint32BE(initBytes, mdhdP + 20)
        : readUint32BE(initBytes, mdhdP + 12)

    const hdlrP = hdlr.start + hdlr.headerSize
    const handlerType = readFourCC(initBytes, hdlrP + 8)
    if (handlerType !== 'vide' && handlerType !== 'soun') continue

    const stbl = findBox(
      initBytes,
      minf.start + minf.headerSize,
      minf.end,
      'stbl'
    )
    if (!stbl) continue
    const stsd = findBox(
      initBytes,
      stbl.start + stbl.headerSize,
      stbl.end,
      'stsd'
    )
    if (!stsd) continue
    const stsdPayloadStart = stsd.start + stsd.headerSize
    if (stsdPayloadStart + 8 > stsd.end) continue

    const sampleEntries = parseBoxes(initBytes, stsdPayloadStart + 8, stsd.end)
    if (sampleEntries.length === 0) continue
    const sampleEntry = sampleEntries[0]
    const sampleEntryBox = initBytes.slice(sampleEntry.start, sampleEntry.end)

    let channelCount = 2
    let sampleRate = timescale
    if (handlerType === 'soun' && sampleEntryBox.length >= 36) {
      channelCount = readUint16BE(sampleEntryBox, 24) || 2
      const sr = readUint32BE(sampleEntryBox, 32) >>> 16
      if (sr > 0) sampleRate = sr
    }

    const defaults = trexDefaults.get(trackId) ?? {
      duration: 0,
      size: 0,
      flags: 0,
    }

    tracks.set(trackId, {
      trackId,
      handlerType,
      timescale: timescale || 90000,
      width,
      height,
      sampleRate,
      channelCount,
      sampleEntryBox,
      defaultSampleDuration: defaults.duration,
      defaultSampleSize: defaults.size,
      defaultSampleFlags: defaults.flags,
      samples: [],
    })
  }

  return tracks
}

const isSyncSampleFromFlags = (flags: number): boolean => {
  // ISO 14496-12: bit 16 = sample_is_non_sync_sample (0 means sync/keyframe)
  const isNonSync = ((flags >>> 16) & 0x01) !== 0
  return !isNonSync
}

const parseMediaFragmentSegment = (
  segmentBytes: Uint8Array,
  tracks: Map<number, InitTrackInfo>
): void => {
  const topBoxes = parseBoxes(segmentBytes, 0, segmentBytes.length)

  for (let i = 0; i < topBoxes.length; i++) {
    const box = topBoxes[i]
    if (box.type !== 'moof') continue

    // Find immediately following mdat (used as fallback when data_offset is absent)
    const nextMdat = topBoxes.slice(i + 1).find(b => b.type === 'mdat')
    const moofChildren = parseBoxes(
      segmentBytes,
      box.start + box.headerSize,
      box.end
    )

    for (const traf of moofChildren) {
      if (traf.type !== 'traf') continue
      const trafChildren = parseBoxes(
        segmentBytes,
        traf.start + traf.headerSize,
        traf.end
      )

      const tfhd = trafChildren.find(b => b.type === 'tfhd')
      if (!tfhd) continue

      const tfhdP = tfhd.start + tfhd.headerSize
      const tfhdFlags = readUint32BE(segmentBytes, tfhdP) & 0x00ffffff
      const trackId = readUint32BE(segmentBytes, tfhdP + 4)
      const track = tracks.get(trackId)
      if (!track) continue

      let cursor = tfhdP + 8
      let baseDataOffset = box.start
      if ((tfhdFlags & 0x000001) !== 0) {
        baseDataOffset = readUint64BE(segmentBytes, cursor)
        cursor += 8
      }
      if ((tfhdFlags & 0x000002) !== 0) cursor += 4 // sample_description_index
      let defaultDuration = track.defaultSampleDuration
      if ((tfhdFlags & 0x000008) !== 0) {
        defaultDuration = readUint32BE(segmentBytes, cursor)
        cursor += 4
      }
      let defaultSize = track.defaultSampleSize
      if ((tfhdFlags & 0x000010) !== 0) {
        defaultSize = readUint32BE(segmentBytes, cursor)
        cursor += 4
      }
      let defaultFlags = track.defaultSampleFlags
      if ((tfhdFlags & 0x000020) !== 0) {
        defaultFlags = readUint32BE(segmentBytes, cursor)
      }

      let implicitDataCursor = nextMdat
        ? nextMdat.start + nextMdat.headerSize
        : box.end

      for (const trun of trafChildren) {
        if (trun.type !== 'trun') continue
        const trunP = trun.start + trun.headerSize
        const trunVersion = segmentBytes[trunP]
        const trunFlags = readUint32BE(segmentBytes, trunP) & 0x00ffffff
        const sampleCount = readUint32BE(segmentBytes, trunP + 4)

        let p = trunP + 8
        let dataPos = implicitDataCursor
        if ((trunFlags & 0x000001) !== 0) {
          const dataOffset = readInt32BE(segmentBytes, p)
          dataPos = baseDataOffset + dataOffset
          p += 4
        }

        let firstSampleFlags: number | undefined
        if ((trunFlags & 0x000004) !== 0) {
          firstSampleFlags = readUint32BE(segmentBytes, p)
          p += 4
        }

        const hasDuration = (trunFlags & 0x000100) !== 0
        const hasSize = (trunFlags & 0x000200) !== 0
        const hasFlags = (trunFlags & 0x000400) !== 0
        const hasCts = (trunFlags & 0x000800) !== 0

        for (let s = 0; s < sampleCount; s++) {
          const duration = hasDuration
            ? readUint32BE(segmentBytes, p)
            : defaultDuration
          if (hasDuration) p += 4

          const size = hasSize ? readUint32BE(segmentBytes, p) : defaultSize
          if (hasSize) p += 4

          let flags = defaultFlags
          if (hasFlags) {
            flags = readUint32BE(segmentBytes, p)
            p += 4
          } else if (s === 0 && firstSampleFlags !== undefined) {
            flags = firstSampleFlags
          }

          let cts = 0
          if (hasCts) {
            cts =
              trunVersion === 1
                ? readInt32BE(segmentBytes, p)
                : readUint32BE(segmentBytes, p)
            p += 4
          }

          if (dataPos < 0 || dataPos + size > segmentBytes.length) {
            break
          }

          track.samples.push({
            data: segmentBytes.subarray(dataPos, dataPos + size),
            duration: duration > 0 ? duration : 1,
            cts,
            isKeyFrame:
              track.handlerType === 'soun'
                ? true
                : isSyncSampleFromFlags(flags),
          })
          dataPos += size
        }

        implicitDataCursor = dataPos
      }
    }
  }
}

export const demuxFmp4Stream = (
  initSegment: Uint8Array,
  mediaSegments: Uint8Array[]
): Result<DemuxedTracks, Error> => {
  const tracks = parseInitSegment(initSegment)
  if (tracks.size === 0) {
    return toErrorResult(
      new Error('Failed to parse fMP4 init segment: no supported tracks found.')
    )
  }

  for (const segment of mediaSegments) {
    parseMediaFragmentSegment(segment, tracks)
  }

  let video: VideoTrackData | undefined
  let audio: AudioTrackData | undefined

  for (const track of tracks.values()) {
    if (track.samples.length === 0) continue
    if (track.handlerType === 'vide' && !video) {
      video = {
        timescale: track.timescale,
        width: track.width || 1280,
        height: track.height || 720,
        sampleEntryBox: track.sampleEntryBox,
        samples: track.samples,
      }
    } else if (track.handlerType === 'soun' && !audio) {
      audio = {
        timescale: track.timescale,
        sampleRate: track.sampleRate,
        channelCount: track.channelCount,
        sampleEntryBox: track.sampleEntryBox,
        samples: track.samples,
      }
    }
  }

  if (!video && !audio) {
    return toErrorResult(
      new Error('Failed to demux fMP4 segments: no media samples extracted.')
    )
  }

  return toSuccessResult({
    ...(video ? { video } : {}),
    ...(audio ? { audio } : {}),
  })
}
