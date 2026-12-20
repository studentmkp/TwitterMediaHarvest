import { MediaMetadata } from './mediaMetadata'
import { Tweet } from './tweet'
import { TweetMedia } from './tweetMedia'
import { TweetUser } from './tweetUser'

describe('MediaMetadata.fromTweetAndMedia', () => {
  const createdAt = new Date('2026-01-15T12:34:56.000Z')

  it.each([
    {
      name: 'tweet with content, altText, displayName, and duplicate hashtags',
      displayName: 'Alice',
      screenName: 'alice_dev',
      content: 'Hello world #art #Art',
      altText: 'A sunset over mountains',
      hashtags: ['art', '#Art', 'art', 'photo'],
      expected: {
        creator: 'Alice (@alice_dev)',
        sourceUrl: 'https://x.com/alice_dev/status/12345',
        description:
          'Hello world #art #Art\n\n[Alt Text]\nA sunset over mountains',
        altText: 'A sunset over mountains',
        hashtags: ['art', 'Art', 'photo'],
        createdAt,
      },
    },
    {
      name: 'tweet with blank displayName and no altText',
      displayName: '   ',
      screenName: 'bob',
      content: 'Just text',
      altText: undefined,
      hashtags: [],
      expected: {
        creator: '@bob',
        sourceUrl: 'https://x.com/bob/status/12345',
        description: 'Just text',
        altText: undefined,
        hashtags: [],
        createdAt,
      },
    },
    {
      name: 'tweet with empty content and only altText',
      displayName: 'Carol',
      screenName: 'carol',
      content: '',
      altText: 'Diagram of architecture',
      hashtags: ['design'],
      expected: {
        creator: 'Carol (@carol)',
        sourceUrl: 'https://x.com/carol/status/12345',
        description: 'Diagram of architecture',
        altText: 'Diagram of architecture',
        hashtags: ['design'],
        createdAt,
      },
    },
  ])(
    'builds metadata for $name',
    ({ displayName, screenName, content, altText, hashtags, expected }) => {
      const media = new TweetMedia({
        index: 0,
        type: 'photo',
        url: 'https://pbs.twimg.com/media/abc.jpg',
        ...(altText ? { altText } : {}),
      })
      const tweet = new Tweet({
        id: '12345',
        content,
        createdAt,
        hashtags,
        user: new TweetUser({
          userId: '1',
          displayName,
          screenName,
          isProtected: false,
        }),
        images: [media],
        videos: [],
      })

      const metadata = MediaMetadata.fromTweetAndMedia(tweet, media)

      expect(metadata.creator).toBe(expected.creator)
      expect(metadata.sourceUrl).toBe(expected.sourceUrl)
      expect(metadata.description).toBe(expected.description)
      expect(metadata.altText).toBe(expected.altText)
      expect(metadata.hashtags).toEqual(expected.hashtags)
      expect(metadata.createdAt).toEqual(expected.createdAt)
    }
  )
})
