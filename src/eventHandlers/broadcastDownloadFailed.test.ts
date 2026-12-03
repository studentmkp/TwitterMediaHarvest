import DownloadFailed from '#domain/events/DownloadFailed'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import { DownloadFailedMessage } from '#libs/webExtMessage'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { generateDownloadConfig } from '#utils/test/downloadConfig'
import { broadcastDownloadFailed } from './broadcastDownloadFailed'

describe('unit test for broadcast download failed handler', () => {
  const publisher = new MockEventPublisher()

  const makeEvent = (reason: string) =>
    new DownloadFailed({
      downloadId: 1,
      reason,
      tweetInfo: new TweetInfo({ screenName: 'name', tweetId: '1145141919' }),
      downloadConfig: generateDownloadConfig(),
    })

  // Which interruptions count as a failure is decided by
  // `publishDownloadFailed`: every event reaching this handler is broadcast.
  it.each(['NETWORK_FAILED', 'FILE_NO_SPACE', 'USER_SHUTDOWN'])(
    'tells the pages which tweet failed to download (reason: %s)',
    async reason => {
      const broadcast = jest.fn().mockResolvedValue(undefined)

      const handle = broadcastDownloadFailed(broadcast)
      await handle(makeEvent(reason), publisher)

      expect(broadcast).toHaveBeenCalledTimes(1)
      const message = broadcast.mock.calls[0][0]
      expect(message).toBeInstanceOf(DownloadFailedMessage)
      expect(message.toObject()).toEqual({
        action: 'download-failed',
        payload: { tweetId: '1145141919', reason },
      })
    }
  )
})
