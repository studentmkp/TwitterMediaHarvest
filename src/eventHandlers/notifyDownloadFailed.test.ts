import DownloadFailed from '#domain/events/DownloadFailed'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import { getNotifier } from '#infra/browserNotifier'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { generateDownloadConfig } from '#utils/test/downloadConfig'
import { notifyDownloadFailed } from './notifyDownloadFailed'
import { i18n } from 'webextension-polyfill'

afterEach(() => jest.restoreAllMocks())

describe('unit test for notify download failed handler', () => {
  const publisher = new MockEventPublisher()

  it('notifies the failed download with the download notification', async () => {
    const notifier = getNotifier()
    jest.spyOn(i18n, 'getMessage').mockImplementation(msg => msg)
    const mockNotify = jest.spyOn(notifier, 'notify')
    const event = new DownloadFailed({
      downloadId: 1,
      reason: 'NETWORK_FAILED',
      tweetInfo: new TweetInfo({ screenName: 'name', tweetId: 'tweetId' }),
      downloadConfig: generateDownloadConfig(),
    })

    const handle = notifyDownloadFailed(notifier)
    await handle(event, publisher)

    expect(mockNotify).toHaveBeenCalledTimes(1)
    expect(mockNotify).toHaveBeenCalledWith(
      'download_1',
      expect.objectContaining({ contextMessage: 'Media Harvest' })
    )
  })
})
