import ThreadsDownloadFailed from '#domain/events/ThreadsDownloadFailed'
import { getNotifier } from '#infra/browserNotifier'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { notifyThreadsDownloadFailed } from './notifyThreadsDownloadFailed'

describe('notifyThreadsDownloadFailed', () => {
  afterEach(() => jest.restoreAllMocks())

  it('notifies with the threads notification id', async () => {
    const notifier = getNotifier()
    const notify = jest.spyOn(notifier, 'notify').mockResolvedValue('')
    const event = new ThreadsDownloadFailed({
      shortcode: 'DfaNgswkQPG',
      username: 'zuck',
    })

    await notifyThreadsDownloadFailed(notifier)(event, new MockEventPublisher())

    expect(notify).toHaveBeenCalledWith(
      'threads_DfaNgswkQPG@zuck',
      expect.objectContaining({
        type: 'basic',
        eventTime: event.occuredAt.getTime(),
      })
    )
  })
})
