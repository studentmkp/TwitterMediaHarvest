import MediaType from '#enums/mediaType'
import Platform from '#enums/platform'
import { generateTweetUser } from '#utils/test/tweetUser'
import { DownloadHistory, DownloadHistoryId } from './downloadHistory'

describe('unit test for download history id', () => {
  it.each([
    {
      name: 'keeps the bare tweet id for x',
      platform: Platform.X,
      postId: '1145141919810',
      expected: '1145141919810',
    },
    {
      name: 'prefixes the shortcode for threads',
      platform: Platform.Threads,
      postId: 'C8abcXYZ',
      expected: 'threads:C8abcXYZ',
    },
  ])('$name', ({ platform, postId, expected }) => {
    expect(DownloadHistoryId.fromPost(platform, postId).value).toBe(expected)
  })
})

describe('unit test for download history', () => {
  it.each([
    {
      name: 'gives the bare tweet id for x',
      platform: Platform.X,
      postId: '1145141919810',
    },
    {
      name: 'strips the platform prefix for threads',
      platform: Platform.Threads,
      postId: 'C8abcXYZ',
    },
  ])('$name', ({ platform, postId }) => {
    const history = new DownloadHistory(
      DownloadHistoryId.fromPost(platform, postId),
      {
        platform,
        downloadTime: new Date(),
        hashtags: [],
        mediaType: MediaType.Image,
        tweetTime: new Date(),
        tweetUser: generateTweetUser(),
      }
    )

    expect(history.postId).toBe(postId)
  })
})
