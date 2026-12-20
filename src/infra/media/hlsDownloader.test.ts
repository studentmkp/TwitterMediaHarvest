import { isErrorResult, isSuccessResult } from '#utils/result'
import {
  type FetchLike,
  HlsDownloader,
  shouldUpgradeToHls,
} from './hlsDownloader'

const makeTextResponse = (text: string, status = 200): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    arrayBuffer: async () => new TextEncoder().encode(text).buffer,
  }) as unknown as Response

const makeBinResponse = (bytes: Uint8Array, status = 200): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => '',
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  }) as unknown as Response

describe('shouldUpgradeToHls', () => {
  it.each([
    {
      name: 'upgrades when mp4Bitrate is undefined (HLS-only)',
      hlsBandwidth: 1000000,
      mp4Bitrate: undefined,
      expected: true,
    },
    {
      name: 'upgrades when HLS bandwidth exceeds mp4Bitrate by >20%',
      hlsBandwidth: 3000000,
      mp4Bitrate: 2176000,
      expected: true,
    },
    {
      name: 'keeps MP4 when HLS bandwidth is within 20% of mp4Bitrate',
      hlsBandwidth: 2500000,
      mp4Bitrate: 2176000,
      expected: false,
    },
    {
      name: 'keeps MP4 when HLS bandwidth is unavailable',
      hlsBandwidth: undefined,
      mp4Bitrate: 2176000,
      expected: false,
    },
  ])('$name', ({ hlsBandwidth, mp4Bitrate, expected }) => {
    expect(shouldUpgradeToHls(hlsBandwidth, mp4Bitrate)).toBe(expected)
  })
})

describe('HlsDownloader', () => {
  it('retries a transiently failing segment before succeeding', async () => {
    const masterUrl = 'https://video.twimg.com/pl/master.m3u8'
    const mediaUrl = 'https://video.twimg.com/pl/720p.m3u8'
    const segUrl = 'https://video.twimg.com/pl/seg0.ts'

    // Minimal valid ADTS audio frame so demuxer + muxer succeeds
    const adtsSeg = new Uint8Array([
      0xff, 0xf1, 0x50, 0x80, 0x01, 0x3f, 0xfc, 0x21, 0x10,
    ])

    let segAttempts = 0
    const fetchFn: FetchLike = async url => {
      if (url === masterUrl) {
        return makeTextResponse(
          '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3000000\n720p.m3u8'
        )
      }
      if (url === mediaUrl) {
        return makeTextResponse(
          '#EXTM3U\n#EXTINF:2.0,\nseg0.ts\n#EXT-X-ENDLIST'
        )
      }
      if (url === segUrl) {
        segAttempts++
        if (segAttempts < 2) return makeBinResponse(new Uint8Array(0), 503)
        return makeBinResponse(adtsSeg, 200)
      }
      return makeTextResponse('not found', 404)
    }

    const downloader = new HlsDownloader({
      fetchFn,
      maxRetries: 3,
      retryDelayMs: 0,
    })

    const result = await downloader.downloadAndRemux(masterUrl)

    expect(segAttempts).toBe(2)
    expect(isSuccessResult(result)).toBe(true)
  })

  it('fails after exhausting retries on a broken segment', async () => {
    const mediaUrl = 'https://video.twimg.com/pl/media.m3u8'
    let attempts = 0
    const fetchFn: FetchLike = async url => {
      if (url === mediaUrl) {
        return makeTextResponse(
          '#EXTM3U\n#EXTINF:2.0,\nseg0.ts\n#EXT-X-ENDLIST'
        )
      }
      attempts++
      return makeBinResponse(new Uint8Array(0), 500)
    }

    const downloader = new HlsDownloader({
      fetchFn,
      maxRetries: 3,
      retryDelayMs: 0,
    })

    const result = await downloader.downloadAndRemux(mediaUrl)

    expect(attempts).toBe(3)
    expect(isErrorResult(result)).toBe(true)
  })
})
