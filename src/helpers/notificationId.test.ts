import {
  extractDownloadId,
  extractThreadsPostRef,
  extractTweetId,
  isDownloadId,
  isThreadsDownloadFailedId,
  isTweetFetchId,
  makeDownloadFailedNotificationId,
  makeThreadsDownloadFailedNotificationId,
  makeTweetFetchErrorNotificationId,
} from './notificationId'

describe('unit test for notification id helper', () => {
  it('can make tweet fetch error notification id', () => {
    expect(makeTweetFetchErrorNotificationId('123')).toBe('tweet_123')
  })

  it('can download failed notification id', () => {
    expect(makeDownloadFailedNotificationId(1)).toBe('download_1')
  })

  it('validate download id', () => {
    const downloadId = 'download_123'
    expect(isDownloadId(downloadId)).toBeTruthy()
    expect(isDownloadId('some_123')).toBeFalsy()
  })

  it('validate tweet id', () => {
    const tweetId = 'tweet_1145141919810'
    expect(isTweetFetchId(tweetId)).toBeTruthy()
    expect(isTweetFetchId('some_123')).toBeFalsy()
  })

  it('can extract download id', () => {
    const downloadId = 'download_123'
    expect(extractDownloadId(downloadId)).toBe(123)
  })

  it('extract tweet id', () => {
    const tweetId = 'tweet_1145141919810'
    expect(extractTweetId(tweetId)).toBe('1145141919810')
  })
})

describe('threads notification id', () => {
  it.each([
    { name: 'plain', shortcode: 'DfaNgswkQPG', username: 'zuck' },
    { name: 'symbols', shortcode: 'C8a-b_XYZ', username: 'mark.z_1' },
  ])('round-trips a $name post', ({ shortcode, username }) => {
    const id = makeThreadsDownloadFailedNotificationId({ shortcode, username })

    expect(id).toBe(`threads_${shortcode}@${username}`)
    expect(isThreadsDownloadFailedId(id)).toBe(true)
    expect(extractThreadsPostRef(id)).toEqual({ shortcode, username })
  })

  it.each([
    { name: 'a tweet id', id: 'tweet_1145141919810' },
    { name: 'a download id', id: 'download_123' },
    { name: 'no username', id: 'threads_DfaNgswkQPG' },
    { name: 'an empty username', id: 'threads_DfaNgswkQPG@' },
    { name: 'no shortcode', id: 'threads_@zuck' },
  ])('rejects $name', ({ id }) => {
    expect(isThreadsDownloadFailedId(id)).toBe(false)
  })

  it.each([
    {
      name: 'tweet',
      id: makeTweetFetchErrorNotificationId('123'),
      isTweet: true,
      isDownload: false,
    },
    {
      name: 'download',
      id: makeDownloadFailedNotificationId(1),
      isTweet: false,
      isDownload: true,
    },
    {
      name: 'threads',
      id: makeThreadsDownloadFailedNotificationId({
        shortcode: '123',
        username: 'zuck',
      }),
      isTweet: false,
      isDownload: false,
    },
  ])('keeps X ids apart from a $name id', ({ id, isTweet, isDownload }) => {
    expect(isTweetFetchId(id)).toBe(isTweet)
    expect(isDownloadId(id)).toBe(isDownload)
  })

  it('refuses to extract from a non-threads id', () => {
    expect(() =>
      extractThreadsPostRef('threads_x' as `threads_${string}@${string}`)
    ).toThrow()
  })
})
