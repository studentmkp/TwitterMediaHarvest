import { isErrorResult, isSuccessResult } from '#utils/result'
import { demuxMpegTsSegments, parseH264SpsDimensions } from './mpegTsDemuxer'

const makeTsPacket = (
  pid: number,
  pusi: boolean,
  payload: Uint8Array
): Uint8Array => {
  const pkt = new Uint8Array(188)
  pkt.fill(0xff)
  pkt[0] = 0x47
  pkt[1] = (pusi ? 0x40 : 0x00) | ((pid >> 8) & 0x1f)
  pkt[2] = pid & 0xff

  const maxPayload = 184
  if (payload.length < maxPayload) {
    // Use adaptation field padding
    const afLen = maxPayload - payload.length - 1
    pkt[3] = 0x30 // adaptation + payload
    pkt[4] = afLen
    if (afLen > 0) pkt[5] = 0x00
    pkt.set(payload, 5 + afLen)
  } else {
    pkt[3] = 0x10 // payload only
    pkt.set(payload.subarray(0, maxPayload), 4)
  }
  return pkt
}

const makePatPacket = (pmtPid: number): Uint8Array => {
  // pointer_field=0, table_id=0, section_length=13, ts_id=1, flags=0xc1, sec=0, last=0, prog=1, pmtPid, crc(4)
  const pat = new Uint8Array([
    0x00,
    0x00,
    0xb0,
    0x0d,
    0x00,
    0x01,
    0xc1,
    0x00,
    0x00,
    0x00,
    0x01,
    0xe0 | ((pmtPid >> 8) & 0x1f),
    pmtPid & 0xff,
    0x00,
    0x00,
    0x00,
    0x00,
  ])
  return makeTsPacket(0x0000, true, pat)
}

const makePmtPacket = (
  pmtPid: number,
  videoPid: number,
  audioPid: number
): Uint8Array => {
  // 2 streams (5 bytes each) + 9 header bytes after section_length + 4 crc = 23 bytes
  const pmt = new Uint8Array([
    0x00, // pointer_field
    0x02, // table_id = PMT
    0xb0,
    23, // section_length
    0x00,
    0x01, // program_number
    0xc1,
    0x00,
    0x00,
    0xe0 | ((videoPid >> 8) & 0x1f),
    videoPid & 0xff, // PCR_PID
    0xf0,
    0x00, // program_info_length = 0
    // Video stream: H.264 (0x1b)
    0x1b,
    0xe0 | ((videoPid >> 8) & 0x1f),
    videoPid & 0xff,
    0xf0,
    0x00,
    // Audio stream: AAC ADTS (0x0f)
    0x0f,
    0xe0 | ((audioPid >> 8) & 0x1f),
    audioPid & 0xff,
    0xf0,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00, // CRC placeholder
  ])
  return makeTsPacket(pmtPid, true, pmt)
}

const encodePts = (pts: number): Uint8Array =>
  new Uint8Array([
    0x21 | (((pts / 0x40000000) & 0x07) << 1),
    (pts / 0x400000) & 0xff,
    0x01 | (((pts / 0x8000) & 0x7f) << 1),
    (pts / 0x80) & 0xff,
    0x01 | ((pts & 0x7f) << 1),
  ])

const makePes = (
  streamId: number,
  pts: number,
  esPayload: Uint8Array
): Uint8Array => {
  const ptsBytes = encodePts(pts)
  const out = new Uint8Array(9 + ptsBytes.length + esPayload.length)
  out[0] = 0x00
  out[1] = 0x00
  out[2] = 0x01
  out[3] = streamId
  out[6] = 0x80
  out[7] = 0x80 // PTS only
  out[8] = 5
  out.set(ptsBytes, 9)
  out.set(esPayload, 14)
  return out
}

const makeAdtsFrame = (rawAac: Uint8Array): Uint8Array => {
  const frameLen = 7 + rawAac.length
  const out = new Uint8Array(frameLen)
  // Sync 0xFFF, MPEG-4, Layer 0, no CRC (1)
  out[0] = 0xff
  out[1] = 0xf1
  // Profile AAC-LC (1), sampleRateIdx=4 (44100Hz), channelCfg=2 (stereo)
  out[2] = (1 << 6) | (4 << 2) | 0
  out[3] = (2 << 6) | ((frameLen >> 11) & 0x03)
  out[4] = (frameLen >> 3) & 0xff
  out[5] = ((frameLen & 0x07) << 5) | 0x1f
  out[6] = 0xfc
  out.set(rawAac, 7)
  return out
}

// Valid minimal Baseline Profile SPS for 320x240
const SPS_320x240 = new Uint8Array([
  0x67, 0x42, 0xc0, 0x1e, 0xd9, 0x01, 0x41, 0xfb, 0x01, 0x10, 0x00, 0x00, 0x03,
  0x00, 0x10, 0x00, 0x00, 0x03, 0x03, 0xc0, 0xf1, 0x42, 0x99, 0x60,
])
const PPS = new Uint8Array([0x68, 0xce, 0x3c, 0x80])
const IDR_SLICE = new Uint8Array([0x65, 0x88, 0x84, 0x21, 0xa0])
const NON_IDR_SLICE = new Uint8Array([0x41, 0x9a, 0x22, 0x10])

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let pos = 0
  for (const p of parts) {
    out.set(p, pos)
    pos += p.length
  }
  return out
}

describe('mpegTsDemuxer', () => {
  it('decodes H.264 SPS dimensions accurately', () => {
    expect(parseH264SpsDimensions(SPS_320x240)).toEqual({
      width: 320,
      height: 240,
    })
  })

  it('demuxes muxed H.264 video and AAC ADTS audio from MPEG-TS packets', () => {
    const startCode = new Uint8Array([0x00, 0x00, 0x00, 0x01])
    const frame1Es = concat(
      startCode,
      SPS_320x240,
      startCode,
      PPS,
      startCode,
      IDR_SLICE
    )
    const frame2Es = concat(startCode, NON_IDR_SLICE)
    const audioEs = makeAdtsFrame(new Uint8Array([0x21, 0x10, 0x04, 0x60]))

    const segment = concat(
      makePatPacket(0x1000),
      makePmtPacket(0x1000, 0x0100, 0x0101),
      makeTsPacket(0x0100, true, makePes(0xe0, 90000, frame1Es)),
      makeTsPacket(0x0100, true, makePes(0xe0, 93000, frame2Es)),
      makeTsPacket(0x0101, true, makePes(0xc0, 90000, audioEs))
    )

    const result = demuxMpegTsSegments([segment])

    expect(isSuccessResult(result)).toBe(true)
    if (!isSuccessResult(result)) return

    expect(result.value.video?.width).toBe(320)
    expect(result.value.video?.height).toBe(240)
    expect(result.value.video?.samples).toHaveLength(2)
    expect(result.value.video?.samples[0].isKeyFrame).toBe(true)
    expect(result.value.video?.samples[0].duration).toBe(3000)
    expect(result.value.video?.samples[1].isKeyFrame).toBe(false)

    expect(result.value.audio?.sampleRate).toBe(44100)
    expect(result.value.audio?.channelCount).toBe(2)
    expect(result.value.audio?.samples).toHaveLength(1)
    expect(result.value.audio?.samples[0].data).toEqual(
      new Uint8Array([0x21, 0x10, 0x04, 0x60])
    )
  })

  it('returns error when no supported streams exist', () => {
    const result = demuxMpegTsSegments([new Uint8Array(188)])
    expect(isErrorResult(result)).toBe(true)
  })
})
