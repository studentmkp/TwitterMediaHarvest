import { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { Tweet } from '#domain/valueObjects/tweet'
import { TweetMedia } from '#domain/valueObjects/tweetMedia'
import { TweetMediaFile } from '#domain/valueObjects/tweetMediaFile'
import { generateTweetUser } from '#utils/test/tweetUser'
import {
  tweetToAvailableTweetMediaFiles,
  tweetToTweetMediaFiles,
} from './tweetToTweetMediaFiles'

describe('unit test for tweet to tweet media files factory', () => {
  it('can make tweet medias from tweet', () => {
    const tweetUser = generateTweetUser()
    const createdAt = new Date(2222, 2, 2)
    const tweet = new Tweet({
      content: '',
      id: '1145141919810',
      user: tweetUser,
      createdAt,
      hashtags: [],
      images: [
        new TweetMedia({
          index: 0,
          type: 'thumbnail',
          url: 'https://foo.bar/hash.png',
        }),
        new TweetMedia({
          index: 3,
          type: 'photo',
          url: 'https://foo.bar/hash.png',
        }),
      ],
      videos: [
        new TweetMedia({
          index: 1,
          type: 'video',
          url: 'https://foo.bar/hash.mp4?tag=12',
        }),
        new TweetMedia({
          index: 2,
          type: 'video',
          url: 'https://foo.bar/hash.mp4',
        }),
      ],
    })

    const tweetMediaFiles = tweetToTweetMediaFiles(tweet).sort(
      (a, b) => a.mapBy(props => props.serial) - b.mapBy(props => props.serial)
    )
    const expectedMetadata = MediaMetadata.fromTweetAndMedia(
      tweet,
      tweet.images[0]
    )

    const expectedFiles = [
      new TweetMediaFile({
        createdAt,
        ext: '.png',
        hash: 'hash',
        serial: 1,
        source: 'https://foo.bar/hash.png:orig',
        tweetId: '1145141919810',
        tweetUser: tweetUser,
        type: 'thumbnail',
        metadata: expectedMetadata,
      }),
      new TweetMediaFile({
        createdAt,
        ext: '.mp4',
        hash: 'hash',
        serial: 2,
        source: 'https://foo.bar/hash.mp4?tag=12',
        tweetId: '1145141919810',
        tweetUser: tweetUser,
        type: 'video',
        metadata: expectedMetadata,
      }),
      new TweetMediaFile({
        createdAt,
        ext: '.mp4',
        hash: 'hash',
        serial: 3,
        source: 'https://foo.bar/hash.mp4',
        tweetId: '1145141919810',
        tweetUser: tweetUser,
        type: 'video',
        metadata: expectedMetadata,
      }),
      new TweetMediaFile({
        createdAt,
        ext: '.png',
        hash: 'hash',
        serial: 4,
        source: 'https://foo.bar/hash?format=png&name=orig',
        tweetId: '1145141919810',
        tweetUser: tweetUser,
        type: 'image',
        metadata: expectedMetadata,
      }),
    ]

    expect(tweetMediaFiles).toStrictEqual(expectedFiles)
  })

  it('skips unavailable media but preserves serial numbers', () => {
    const tweetUser = generateTweetUser()
    const createdAt = new Date(2222, 2, 2)
    const tweet = new Tweet({
      content: '',
      id: '1145141919810',
      user: tweetUser,
      createdAt,
      hashtags: [],
      images: [
        new TweetMedia({
          index: 0,
          type: 'thumbnail',
          url: 'https://foo.bar/hash.png',
        }),
        new TweetMedia({
          index: 3,
          type: 'photo',
          url: 'https://foo.bar/hash.png',
          available: false,
        }),
      ],
      videos: [
        new TweetMedia({
          index: 1,
          type: 'video',
          url: 'https://foo.bar/hash.mp4?tag=12',
        }),
        new TweetMedia({
          index: 2,
          type: 'video',
          url: 'https://foo.bar/hash.mp4',
        }),
      ],
    })

    const tweetMediaFiles = tweetToAvailableTweetMediaFiles(tweet).sort(
      (a, b) => a.mapBy(props => props.serial) - b.mapBy(props => props.serial)
    )
    const expectedMetadata = MediaMetadata.fromTweetAndMedia(
      tweet,
      tweet.images[0]
    )

    const expectedFiles = [
      new TweetMediaFile({
        createdAt,
        ext: '.png',
        hash: 'hash',
        serial: 1,
        source: 'https://foo.bar/hash.png:orig',
        tweetId: '1145141919810',
        tweetUser: tweetUser,
        type: 'thumbnail',
        metadata: expectedMetadata,
      }),
      new TweetMediaFile({
        createdAt,
        ext: '.mp4',
        hash: 'hash',
        serial: 2,
        source: 'https://foo.bar/hash.mp4?tag=12',
        tweetId: '1145141919810',
        tweetUser: tweetUser,
        type: 'video',
        metadata: expectedMetadata,
      }),
      new TweetMediaFile({
        createdAt,
        ext: '.mp4',
        hash: 'hash',
        serial: 3,
        source: 'https://foo.bar/hash.mp4',
        tweetId: '1145141919810',
        tweetUser: tweetUser,
        type: 'video',
        metadata: expectedMetadata,
      }),
    ]

    expect(tweetMediaFiles).toStrictEqual(expectedFiles)
  })

  it.each([
    {
      name: 'HLS-only video normalizes .m3u8 extension to .mp4',
      media: new TweetMedia({
        index: 0,
        type: 'video',
        url: 'https://video.twimg.com/ext_tw_video/1/pl/abc.m3u8?tag=12',
        hlsUrl: 'https://video.twimg.com/ext_tw_video/1/pl/abc.m3u8?tag=12',
      }),
      expectedExt: '.mp4',
      expectedHlsUrl:
        'https://video.twimg.com/ext_tw_video/1/pl/abc.m3u8?tag=12',
      expectedMp4Bitrate: undefined,
    },
    {
      name: 'MP4 video with HLS variant preserves hlsUrl and mp4Bitrate',
      media: new TweetMedia({
        index: 0,
        type: 'video',
        url: 'https://video.twimg.com/ext_tw_video/1/vid/abc.mp4?tag=12',
        hlsUrl: 'https://video.twimg.com/ext_tw_video/1/pl/abc.m3u8?tag=12',
        mp4Bitrate: 2176000,
      }),
      expectedExt: '.mp4',
      expectedHlsUrl:
        'https://video.twimg.com/ext_tw_video/1/pl/abc.m3u8?tag=12',
      expectedMp4Bitrate: 2176000,
    },
  ])('$name', ({ media, expectedExt, expectedHlsUrl, expectedMp4Bitrate }) => {
    const tweet = new Tweet({
      content: 'video post',
      id: '999',
      user: generateTweetUser(),
      createdAt: new Date('2026-01-01T00:00:00Z'),
      hashtags: ['clip'],
      images: [],
      videos: [media],
    })

    const [file] = tweetToAvailableTweetMediaFiles(tweet)

    expect(file.mapBy(p => p.ext)).toBe(expectedExt)
    expect(file.mapBy(p => p.hlsUrl)).toBe(expectedHlsUrl)
    expect(file.mapBy(p => p.mp4Bitrate)).toBe(expectedMp4Bitrate)
    expect(file.mapBy(p => p.metadata?.hashtags)).toEqual(['clip'])
  })
})
