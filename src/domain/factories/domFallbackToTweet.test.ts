import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import { createdAtFromTweetId } from '#libs/XApi/parsers/snowflake'
import { domFallbackToTweet } from './domFallbackToTweet'
import { tweetToAvailableTweetMediaFiles } from './tweetToTweetMediaFiles'

describe('domFallbackToTweet', () => {
  const tweetInfo = new TweetInfo({
    tweetId: '1915351258162250129',
    screenName: 'alice',
  })

  it.each([
    {
      name: 'complete metadata with explicit createdAt and hashtags',
      fallback: {
        images: [
          {
            url: 'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv.png',
            altText: 'Artwork',
          },
          {
            url: 'https://pbs.twimg.com/media/GpSxzlHbYAUBbsw.jpg',
          },
        ],
        displayName: 'Alice Artist',
        content: 'New work #illustration #original',
        createdAt: 1745490300000,
        hasVideo: false,
      },
      expectedDisplayName: 'Alice Artist',
      expectedCreatedAt: new Date(1745490300000),
      expectedHashtags: ['illustration', 'original'],
    },
    {
      name: 'minimal metadata falls back to screenName and Snowflake timestamp',
      fallback: {
        images: [{ url: 'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv.jpg' }],
      },
      expectedDisplayName: 'alice',
      expectedCreatedAt: createdAtFromTweetId('1915351258162250129'),
      expectedHashtags: [],
    },
  ])(
    'builds standard Tweet and orig media files for $name',
    ({
      fallback,
      expectedDisplayName,
      expectedCreatedAt,
      expectedHashtags,
    }) => {
      const tweet = domFallbackToTweet(tweetInfo, fallback)

      expect(tweet.id).toBe(tweetInfo.tweetId)
      expect(tweet.videos).toHaveLength(0)
      expect(tweet.images).toHaveLength(fallback.images.length)
      expect(tweet.user.mapBy(p => p.displayName)).toBe(expectedDisplayName)
      expect(tweet.user.mapBy(p => p.screenName)).toBe('alice')
      expect(tweet.mapBy(p => p.createdAt)).toEqual(expectedCreatedAt)
      expect(tweet.mapBy(p => p.hashtags)).toEqual(expectedHashtags)

      const mediaFiles = tweetToAvailableTweetMediaFiles(tweet)
      expect(mediaFiles).toHaveLength(fallback.images.length)
      expect(mediaFiles[0].mapBy(p => p.source)).toContain('name=orig')
    }
  )
})
