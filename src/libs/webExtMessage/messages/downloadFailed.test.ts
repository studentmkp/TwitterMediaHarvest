import { DownloadFailedMessage } from './downloadFailed'
import { DownloadTweetMediaMessage } from './downloadTweetMedia'

describe('unit test for download failed web ext message', () => {
  const payload = { tweetId: '1145141919', reason: 'NETWORK_FAILED' }

  it('can validate valid message', () => {
    const { value, error } = DownloadFailedMessage.validate(
      new DownloadFailedMessage(payload).toObject()
    )

    expect(error).toBeUndefined()
    expect(value?.payload).toEqual(payload)
  })

  it.each([
    { name: 'not a message', message: '123' },
    { name: 'nothing', message: undefined },
    {
      name: 'a message of another action',
      message: new DownloadTweetMediaMessage({
        tweetId: '1145141919',
        screenName: 'name',
      }).toObject(),
    },
    {
      name: 'a message without the tweet id',
      message: {
        action: 'download-failed',
        payload: { reason: 'NETWORK_FAILED' },
      },
    },
  ])('can reject $name', ({ message }) => {
    const { value, error } = DownloadFailedMessage.validate(message)

    expect(error).toBeDefined()
    expect(value).toBeUndefined()
  })

  it('can make response', () => {
    const message = new DownloadFailedMessage(payload)

    expect(message.makeResponse(true)).toEqual({ status: 'ok' })
    expect(message.makeResponse(false, 'nope')).toEqual({
      status: 'error',
      reason: 'nope',
    })
  })
})
