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

const TS_PACKET_SIZE = 188
const TS_SYNC_BYTE = 0x47
const STREAM_TYPE_H264 = 0x1b
const STREAM_TYPE_AAC = 0x0f
const MPEG_TIMESCALE = 90000
const PTS_WRAP = 0x200000000 // 2^33

const ADTS_SAMPLE_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025,
  8000, 7350,
] as const

const concatChunks = (chunks: Uint8Array[]): Uint8Array => {
  if (chunks.length === 1) return chunks[0]
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0)
  const out = new Uint8Array(total)
  let pos = 0
  for (const chunk of chunks) {
    out.set(chunk, pos)
    pos += chunk.byteLength
  }
  return out
}

const decodePesTimestamp = (pes: Uint8Array, offset: number): number => {
  // 33-bit timestamp split across 5 bytes:
  // [7..4]=marker [3..1]=ts[32..30] [0]=1
  // [7..0]=ts[29..22]
  // [7..1]=ts[21..15] [0]=1
  // [7..0]=ts[14..7]
  // [7..1]=ts[6..0] [0]=1
  const hi = (pes[offset] >>> 1) & 0x07
  const mid1 = pes[offset + 1]
  const mid2 = (pes[offset + 2] >>> 1) & 0x7f
  const lo1 = pes[offset + 3]
  const lo2 = (pes[offset + 4] >>> 1) & 0x7f
  return (
    hi * 0x40000000 + // * 2^30
    mid1 * 0x400000 + // * 2^22
    mid2 * 0x8000 + // * 2^15
    lo1 * 0x80 + // * 2^7
    lo2
  )
}

type PesPacket = {
  pts?: number
  dts?: number
  payload: Uint8Array
}

const parsePesPacket = (data: Uint8Array): PesPacket | undefined => {
  if (
    data.length < 9 ||
    data[0] !== 0x00 ||
    data[1] !== 0x00 ||
    data[2] !== 0x01
  ) {
    return undefined
  }
  const ptsDtsFlags = (data[7] >>> 6) & 0x03
  const headerDataLen = data[8]
  const payloadStart = 9 + headerDataLen
  if (payloadStart > data.length) return undefined

  let pts: number | undefined
  let dts: number | undefined

  if (ptsDtsFlags === 0x02 && data.length >= 14) {
    pts = decodePesTimestamp(data, 9)
    dts = pts
  } else if (ptsDtsFlags === 0x03 && data.length >= 19) {
    pts = decodePesTimestamp(data, 9)
    dts = decodePesTimestamp(data, 14)
  }

  return { pts, dts, payload: data.subarray(payloadStart) }
}

/**
 * Splits an Annex-B H.264 byte stream into individual NAL units (without start codes).
 */
const splitAnnexBNalus = (data: Uint8Array): Uint8Array[] => {
  const nalus: Uint8Array[] = []
  const len = data.length
  let i = 0
  let naluStart = -1

  while (i < len) {
    let startCodeLen = 0
    if (
      i + 3 < len &&
      data[i] === 0x00 &&
      data[i + 1] === 0x00 &&
      data[i + 2] === 0x00 &&
      data[i + 3] === 0x01
    ) {
      startCodeLen = 4
    } else if (
      i + 2 < len &&
      data[i] === 0x00 &&
      data[i + 1] === 0x00 &&
      data[i + 2] === 0x01
    ) {
      startCodeLen = 3
    }

    if (startCodeLen > 0) {
      if (naluStart !== -1 && i > naluStart) {
        nalus.push(data.subarray(naluStart, i))
      }
      i += startCodeLen
      naluStart = i
    } else {
      i++
    }
  }

  if (naluStart !== -1 && naluStart < len) {
    nalus.push(data.subarray(naluStart, len))
  }

  return nalus
}

class BitReader {
  private bitPos = 0

  constructor(private readonly data: Uint8Array) {}

  readBits(count: number): number {
    let value = 0
    for (let i = 0; i < count; i++) {
      const byteIdx = this.bitPos >>> 3
      if (byteIdx >= this.data.length) return value
      const bitIdx = 7 - (this.bitPos & 7)
      value = (value << 1) | ((this.data[byteIdx] >>> bitIdx) & 1)
      this.bitPos++
    }
    return value
  }

  readBit(): number {
    return this.readBits(1)
  }

  readUE(): number {
    let leadingZeros = 0
    while (
      this.bitPos < this.data.length * 8 &&
      this.readBit() === 0 &&
      leadingZeros < 32
    ) {
      leadingZeros++
    }
    if (leadingZeros === 0) return 0
    return (1 << leadingZeros) - 1 + this.readBits(leadingZeros)
  }

  readSE(): number {
    const code = this.readUE()
    return (code & 1) !== 0 ? (code + 1) >>> 1 : -(code >>> 1)
  }
}

const removeEmulationPreventionBytes = (nalu: Uint8Array): Uint8Array => {
  const out: number[] = []
  for (let i = 0; i < nalu.length; i++) {
    if (
      i >= 2 &&
      nalu[i] === 0x03 &&
      nalu[i - 1] === 0x00 &&
      nalu[i - 2] === 0x00
    ) {
      continue
    }
    out.push(nalu[i])
  }
  return new Uint8Array(out)
}

const HIGH_PROFILES = new Set([
  100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134,
])

/**
 * Extracts decoded width & height from an H.264 SPS NAL unit (including crop offsets).
 */
export const parseH264SpsDimensions = (
  spsNalu: Uint8Array
): { width: number; height: number } => {
  try {
    const rbsp = removeEmulationPreventionBytes(spsNalu.subarray(1))
    const br = new BitReader(rbsp)

    const profileIdc = br.readBits(8)
    br.readBits(8) // constraint flags
    br.readBits(8) // level_idc
    br.readUE() // seq_parameter_set_id

    let chromaFormatIdc = 1
    if (HIGH_PROFILES.has(profileIdc)) {
      chromaFormatIdc = br.readUE()
      if (chromaFormatIdc === 3) {
        br.readBit() // separate_colour_plane_flag
      }
      br.readUE() // bit_depth_luma_minus8
      br.readUE() // bit_depth_chroma_minus8
      br.readBit() // qpprime_y_zero_transform_bypass_flag
      const seqScalingMatrixPresent = br.readBit()
      if (seqScalingMatrixPresent) {
        const count = chromaFormatIdc !== 3 ? 8 : 12
        for (let i = 0; i < count; i++) {
          if (br.readBit()) {
            const sizeOfList = i < 6 ? 16 : 64
            let lastScale = 8
            let nextScale = 8
            for (let j = 0; j < sizeOfList; j++) {
              if (nextScale !== 0) {
                const deltaScale = br.readSE()
                nextScale = (lastScale + deltaScale + 256) % 256
              }
              lastScale = nextScale === 0 ? lastScale : nextScale
            }
          }
        }
      }
    }

    br.readUE() // log2_max_frame_num_minus4
    const picOrderCntType = br.readUE()
    if (picOrderCntType === 0) {
      br.readUE() // log2_max_pic_order_cnt_lsb_minus4
    } else if (picOrderCntType === 1) {
      br.readBit()
      br.readSE()
      br.readSE()
      const numRefFramesInPicOrderCntCycle = br.readUE()
      for (let i = 0; i < numRefFramesInPicOrderCntCycle; i++) {
        br.readSE()
      }
    }

    br.readUE() // max_num_ref_frames
    br.readBit() // gaps_in_frame_num_value_allowed_flag
    const picWidthInMbsMinus1 = br.readUE()
    const picHeightInMapUnitsMinus1 = br.readUE()
    const frameMbsOnlyFlag = br.readBit()
    if (!frameMbsOnlyFlag) {
      br.readBit() // mb_adaptive_frame_field_flag
    }
    br.readBit() // direct_8x8_inference_flag

    let cropLeft = 0
    let cropRight = 0
    let cropTop = 0
    let cropBottom = 0
    if (br.readBit()) {
      cropLeft = br.readUE()
      cropRight = br.readUE()
      cropTop = br.readUE()
      cropBottom = br.readUE()
    }

    const cropUnitX = chromaFormatIdc === 0 ? 1 : chromaFormatIdc === 3 ? 1 : 2
    const cropUnitY =
      (chromaFormatIdc === 0 ? 1 : chromaFormatIdc === 1 ? 2 : 1) *
      (2 - frameMbsOnlyFlag)

    const width =
      (picWidthInMbsMinus1 + 1) * 16 - (cropLeft + cropRight) * cropUnitX
    const height =
      (2 - frameMbsOnlyFlag) * (picHeightInMapUnitsMinus1 + 1) * 16 -
      (cropTop + cropBottom) * cropUnitY

    if (width > 0 && height > 0) {
      return { width, height }
    }
  } catch {
    // Fall back to default dimensions if SPS parsing encounters unexpected bits
  }
  return { width: 1280, height: 720 }
}

const bytesEqual = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

const packAvccSample = (nalus: Uint8Array[]): Uint8Array => {
  const total = nalus.reduce((sum, n) => sum + 4 + n.byteLength, 0)
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  let pos = 0
  for (const nalu of nalus) {
    view.setUint32(pos, nalu.byteLength, false)
    out.set(nalu, pos + 4)
    pos += 4 + nalu.byteLength
  }
  return out
}

const parseAdtsFrames = (
  data: Uint8Array
):
  | {
      sampleRate: number
      channelCount: number
      audioSpecificConfig: Uint8Array
      frames: Uint8Array[]
    }
  | undefined => {
  const frames: Uint8Array[] = []
  let sampleRate = 44100
  let channelCount = 2
  let audioSpecificConfig: Uint8Array | undefined

  let i = 0
  while (i + 7 <= data.length) {
    // Sync word: 12 bits all 1 (0xFFF)
    if (data[i] !== 0xff || (data[i + 1] & 0xf0) !== 0xf0) {
      i++
      continue
    }

    const protectionAbsent = data[i + 1] & 0x01
    const headerLen = protectionAbsent ? 7 : 9
    const profile = ((data[i + 2] >>> 6) & 0x03) + 1 // MPEG-4 Audio Object Type (2 = AAC-LC)
    const sampleRateIdx = (data[i + 2] >>> 2) & 0x0f
    const channelCfg =
      ((data[i + 2] & 0x01) << 2) | ((data[i + 3] >>> 6) & 0x03)
    const frameLen =
      ((data[i + 3] & 0x03) << 11) |
      (data[i + 4] << 3) |
      ((data[i + 5] >>> 5) & 0x07)

    if (frameLen < headerLen || i + frameLen > data.length) {
      break
    }

    if (!audioSpecificConfig) {
      sampleRate = ADTS_SAMPLE_RATES[sampleRateIdx] ?? 44100
      channelCount = channelCfg || 2
      audioSpecificConfig = new Uint8Array([
        ((profile & 0x1f) << 3) | ((sampleRateIdx & 0x0f) >>> 1),
        ((sampleRateIdx & 0x01) << 7) | ((channelCfg & 0x0f) << 3),
      ])
    }

    frames.push(data.subarray(i + headerLen, i + frameLen))
    i += frameLen
  }

  if (frames.length === 0 || !audioSpecificConfig) return undefined
  return { sampleRate, channelCount, audioSpecificConfig, frames }
}

const unwrapTimestampDelta = (next: number, prev: number): number => {
  let diff = next - prev
  if (diff < -PTS_WRAP / 2) diff += PTS_WRAP
  else if (diff > PTS_WRAP / 2) diff -= PTS_WRAP
  return diff
}

export const demuxMpegTsSegments = (
  segments: Uint8Array[]
): Result<DemuxedTracks, Error> => {
  let pmtPid: number | undefined
  let videoPid: number | undefined
  let audioPid: number | undefined

  const videoPesList: PesPacket[] = []
  const audioPesList: PesPacket[] = []
  let currentVideoChunks: Uint8Array[] = []
  let currentAudioChunks: Uint8Array[] = []

  const flushPes = (kind: 'video' | 'audio') => {
    const chunks = kind === 'video' ? currentVideoChunks : currentAudioChunks
    if (chunks.length === 0) return
    const pes = parsePesPacket(concatChunks(chunks))
    if (pes && pes.payload.length > 0) {
      if (kind === 'video') videoPesList.push(pes)
      else audioPesList.push(pes)
    }
    if (kind === 'video') currentVideoChunks = []
    else currentAudioChunks = []
  }

  for (const segment of segments) {
    // Find first 0x47 sync byte
    let offset = 0
    while (offset < segment.length && segment[offset] !== TS_SYNC_BYTE) {
      offset++
    }

    for (
      ;
      offset + TS_PACKET_SIZE <= segment.length;
      offset += TS_PACKET_SIZE
    ) {
      if (segment[offset] !== TS_SYNC_BYTE) {
        // Attempt resync
        let resync = offset + 1
        while (resync < segment.length && segment[resync] !== TS_SYNC_BYTE) {
          resync++
        }
        offset = resync - TS_PACKET_SIZE
        continue
      }

      const pusi = (segment[offset + 1] & 0x40) !== 0
      const pid = ((segment[offset + 1] & 0x1f) << 8) | segment[offset + 2]
      const afc = (segment[offset + 3] >>> 4) & 0x03
      const hasAdaptation = (afc & 0x02) !== 0
      const hasPayload = (afc & 0x01) !== 0

      if (!hasPayload) continue

      let payloadOffset = offset + 4
      if (hasAdaptation) {
        const afLen = segment[payloadOffset]
        payloadOffset += 1 + afLen
      }
      if (payloadOffset >= offset + TS_PACKET_SIZE) continue

      const payload = segment.subarray(payloadOffset, offset + TS_PACKET_SIZE)

      if (pid === 0x0000) {
        // PAT
        const start = pusi ? 1 + payload[0] : 0
        if (start + 8 <= payload.length && payload[start] === 0x00) {
          const secLen = ((payload[start + 1] & 0x0f) << 8) | payload[start + 2]
          const entriesEnd = Math.min(payload.length, start + 3 + secLen - 4)
          for (let p = start + 8; p + 4 <= entriesEnd; p += 4) {
            const programNum = (payload[p] << 8) | payload[p + 1]
            if (programNum !== 0) {
              pmtPid = ((payload[p + 2] & 0x1f) << 8) | payload[p + 3]
              break
            }
          }
        }
      } else if (pmtPid !== undefined && pid === pmtPid) {
        // PMT
        const start = pusi ? 1 + payload[0] : 0
        if (start + 12 <= payload.length && payload[start] === 0x02) {
          const secLen = ((payload[start + 1] & 0x0f) << 8) | payload[start + 2]
          const programInfoLen =
            ((payload[start + 10] & 0x0f) << 8) | payload[start + 11]
          let p = start + 12 + programInfoLen
          const entriesEnd = Math.min(payload.length, start + 3 + secLen - 4)
          while (p + 5 <= entriesEnd) {
            const streamType = payload[p]
            const esPid = ((payload[p + 1] & 0x1f) << 8) | payload[p + 2]
            const esInfoLen = ((payload[p + 3] & 0x0f) << 8) | payload[p + 4]
            if (streamType === STREAM_TYPE_H264 && videoPid === undefined) {
              videoPid = esPid
            } else if (
              streamType === STREAM_TYPE_AAC &&
              audioPid === undefined
            ) {
              audioPid = esPid
            }
            p += 5 + esInfoLen
          }
        }
      } else if (videoPid !== undefined && pid === videoPid) {
        if (pusi) flushPes('video')
        currentVideoChunks.push(payload)
      } else if (audioPid !== undefined && pid === audioPid) {
        if (pusi) flushPes('audio')
        currentAudioChunks.push(payload)
      }
    }
  }

  flushPes('video')
  flushPes('audio')

  // Build video track
  let videoTrack: VideoTrackData | undefined
  if (videoPesList.length > 0) {
    const spsList: Uint8Array[] = []
    const ppsList: Uint8Array[] = []
    const rawVideoFrames: {
      data: Uint8Array
      dts: number
      pts: number
      isKeyFrame: boolean
    }[] = []

    let fallbackDts = 0
    for (const pes of videoPesList) {
      const nalus = splitAnnexBNalus(pes.payload)
      const frameNalus: Uint8Array[] = []
      let isKeyFrame = false

      for (const nalu of nalus) {
        if (nalu.length === 0) continue
        const naluType = nalu[0] & 0x1f
        if (naluType === 7) {
          if (!spsList.some(existing => bytesEqual(existing, nalu))) {
            spsList.push(nalu)
          }
        } else if (naluType === 8) {
          if (!ppsList.some(existing => bytesEqual(existing, nalu))) {
            ppsList.push(nalu)
          }
        } else if (naluType === 9) {
          // Skip Access Unit Delimiter
        } else {
          if (naluType === 5) isKeyFrame = true
          frameNalus.push(nalu)
        }
      }

      if (frameNalus.length > 0) {
        const dts = pes.dts ?? pes.pts ?? fallbackDts
        const pts = pes.pts ?? dts
        fallbackDts = dts + 3000
        rawVideoFrames.push({
          data: packAvccSample(frameNalus),
          dts,
          pts,
          isKeyFrame,
        })
      }
    }

    if (rawVideoFrames.length > 0 && spsList.length > 0 && ppsList.length > 0) {
      const { width, height } = parseH264SpsDimensions(spsList[0])
      const samples: MediaSample[] = []
      let lastDuration = 3000

      for (let i = 0; i < rawVideoFrames.length; i++) {
        const curr = rawVideoFrames[i]
        let duration = lastDuration
        if (i + 1 < rawVideoFrames.length) {
          const delta = unwrapTimestampDelta(
            rawVideoFrames[i + 1].dts,
            curr.dts
          )
          if (delta > 0 && delta < MPEG_TIMESCALE * 10) {
            duration = delta
            lastDuration = delta
          }
        }
        const cts = unwrapTimestampDelta(curr.pts, curr.dts)
        samples.push({
          data: curr.data,
          duration,
          cts,
          isKeyFrame: curr.isKeyFrame,
        })
      }

      videoTrack = {
        timescale: MPEG_TIMESCALE,
        width,
        height,
        sps: spsList,
        pps: ppsList,
        samples,
      }
    }
  }

  // Build audio track (from TS audio PES or raw ADTS segments)
  let audioTrack: AudioTrackData | undefined
  if (audioPesList.length > 0) {
    const allAudioBytes = concatChunks(audioPesList.map(p => p.payload))
    const adts = parseAdtsFrames(allAudioBytes)
    if (adts) {
      audioTrack = {
        timescale: adts.sampleRate,
        sampleRate: adts.sampleRate,
        channelCount: adts.channelCount,
        audioSpecificConfig: adts.audioSpecificConfig,
        samples: adts.frames.map(frame => ({
          data: frame,
          duration: 1024,
          cts: 0,
          isKeyFrame: true,
        })),
      }
    }
  } else if (!videoTrack) {
    // Support standalone raw ADTS audio segments (e.g., separate audio playlist)
    const allBytes = concatChunks(segments)
    const adts = parseAdtsFrames(allBytes)
    if (adts) {
      audioTrack = {
        timescale: adts.sampleRate,
        sampleRate: adts.sampleRate,
        channelCount: adts.channelCount,
        audioSpecificConfig: adts.audioSpecificConfig,
        samples: adts.frames.map(frame => ({
          data: frame,
          duration: 1024,
          cts: 0,
          isKeyFrame: true,
        })),
      }
    }
  }

  if (!videoTrack && !audioTrack) {
    return toErrorResult(
      new Error('Failed to demux MPEG-TS: no supported H.264/AAC tracks found.')
    )
  }

  return toSuccessResult({
    ...(videoTrack ? { video: videoTrack } : {}),
    ...(audioTrack ? { audio: audioTrack } : {}),
  })
}
