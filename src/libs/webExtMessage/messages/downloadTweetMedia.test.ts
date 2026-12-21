import { DownloadTweetMediaMessage } from './downloadTweetMedia'

describe('unit test for download tweet media web ext message', () => {
  it.each([
    {
      name: 'without domFallback',
      payload: {
        screenName: '123',
        tweetId: '123',
      },
    },
    {
      name: 'with domFallback image snapshot',
      payload: {
        screenName: 'alice',
        tweetId: '123456',
        domFallback: {
          images: [
            {
              url: 'https://pbs.twimg.com/media/abc.jpg',
              altText: 'A cat',
            },
          ],
          displayName: 'Alice',
          content: 'Hello #world',
          createdAt: 1700000000000,
          hasVideo: false,
        },
      },
    },
  ])('can validate valid message ($name)', ({ payload }) => {
    const message = new DownloadTweetMediaMessage(payload)
    const { value, error } = DownloadTweetMediaMessage.validate(
      message.toObject()
    )

    expect(value).toBeDefined()
    expect(error).toBeUndefined()
  })

  it('can validate invalid message', () => {
    const { value, error } = DownloadTweetMediaMessage.validate('123')

    expect(error).toBeDefined()
    expect(value).toBeUndefined()
  })

  it('can make response', () => {
    const message = new DownloadTweetMediaMessage({
      screenName: '123',
      tweetId: '123',
    })

    const okResp = message.makeResponse(true)
    expect(okResp.status).toBe('ok')

    const errResp = message.makeResponse(false, 'nope')
    expect(errResp.status).toBe('error')
    expect(errResp.reason).toBe('nope')
  })
})
