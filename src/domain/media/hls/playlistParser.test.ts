import { isErrorResult, isSuccessResult } from '#utils/result'
import {
  parseAttributeList,
  parseHlsPlaylist,
  selectBestHlsStream,
} from './playlistParser'

describe('playlistParser', () => {
  it('parses RFC 8216 attribute lists including quoted commas', () => {
    const attrs = parseAttributeList(
      'BANDWIDTH=2176000,RESOLUTION=1280x720,CODECS="avc1.640020,mp4a.40.2",AUDIO="audio-0"'
    )

    expect(attrs).toEqual({
      BANDWIDTH: '2176000',
      RESOLUTION: '1280x720',
      CODECS: 'avc1.640020,mp4a.40.2',
      AUDIO: 'audio-0',
    })
  })

  it('parses master playlist and selects highest bandwidth variant with matching audio rendition', () => {
    const m3u8 = [
      '#EXTM3U',
      '#EXT-X-VERSION:6',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio-high",NAME="English",DEFAULT=YES,AUTOSELECT=YES,URI="/audio/high.m3u8"',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio-low",NAME="Low",DEFAULT=YES,URI="/audio/low.m3u8"',
      '#EXT-X-STREAM-INF:BANDWIDTH=832000,RESOLUTION=640x360,AUDIO="audio-low"',
      '/video/360p.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=5000000,AVERAGE-BANDWIDTH=4500000,RESOLUTION=1920x1080,CODECS="avc1.640028",AUDIO="audio-high"',
      'video/1080p.m3u8?tag=27',
    ].join('\n')

    const parsed = parseHlsPlaylist(
      m3u8,
      'https://video.twimg.com/amplify_video/1/pl/master.m3u8'
    )

    expect(isSuccessResult(parsed)).toBe(true)
    if (!isSuccessResult(parsed) || parsed.value.kind !== 'master') return

    const selected = selectBestHlsStream(parsed.value)
    expect(selected.variant).toEqual({
      url: 'https://video.twimg.com/amplify_video/1/pl/video/1080p.m3u8?tag=27',
      bandwidth: 5000000,
      averageBandwidth: 4500000,
      resolution: { width: 1920, height: 1080 },
      codecs: 'avc1.640028',
      audioGroupId: 'audio-high',
    })
    expect(selected.audio).toEqual({
      groupId: 'audio-high',
      name: 'English',
      url: 'https://video.twimg.com/audio/high.m3u8',
      isDefault: true,
      isAutoselect: true,
    })
  })

  it.each([
    {
      name: 'MPEG-TS media playlist',
      m3u8: [
        '#EXTM3U',
        '#EXT-X-TARGETDURATION:6',
        '#EXTINF:6.000,',
        'seg0.ts',
        '#EXTINF:4.500,',
        '/abs/seg1.ts',
        '#EXT-X-ENDLIST',
      ].join('\n'),
      expectedInitUrl: undefined,
      expectedSegments: [
        { url: 'https://video.twimg.com/pl/seg0.ts', duration: 6 },
        { url: 'https://video.twimg.com/abs/seg1.ts', duration: 4.5 },
      ],
    },
    {
      name: 'fMP4 media playlist with #EXT-X-MAP and byte ranges',
      m3u8: [
        '#EXTM3U',
        '#EXT-X-MAP:URI="init.mp4",BYTERANGE="700@0"',
        '#EXTINF:3.0,',
        '#EXT-X-BYTERANGE:1000@700',
        'media.m4s',
        '#EXTINF:3.0,',
        '#EXT-X-BYTERANGE:1200',
        'media.m4s',
        '#EXT-X-ENDLIST',
      ].join('\n'),
      expectedInitUrl: 'https://video.twimg.com/pl/init.mp4',
      expectedSegments: [
        {
          url: 'https://video.twimg.com/pl/media.m4s',
          duration: 3,
          byteRange: { length: 1000, offset: 700 },
        },
        {
          url: 'https://video.twimg.com/pl/media.m4s',
          duration: 3,
          byteRange: { length: 1200, offset: 1700 },
        },
      ],
    },
  ])('parses $name', ({ m3u8, expectedInitUrl, expectedSegments }) => {
    const parsed = parseHlsPlaylist(
      m3u8,
      'https://video.twimg.com/pl/list.m3u8'
    )

    expect(isSuccessResult(parsed)).toBe(true)
    if (!isSuccessResult(parsed) || parsed.value.kind !== 'media') return

    expect(parsed.value.initMap?.url).toBe(expectedInitUrl)
    expect(parsed.value.segments).toEqual(expectedSegments)
  })

  it.each([
    { name: 'missing #EXTM3U header', text: '<html>Not a playlist</html>' },
    {
      name: 'encrypted AES-128 media playlist',
      text: '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n#EXTINF:5,\nseg.ts',
    },
    {
      name: 'media playlist with no segments',
      text: '#EXTM3U\n#EXT-X-ENDLIST',
    },
  ])('rejects invalid playlist: $name', ({ text }) => {
    const parsed = parseHlsPlaylist(
      text,
      'https://video.twimg.com/pl/list.m3u8'
    )
    expect(isErrorResult(parsed)).toBe(true)
  })
})
