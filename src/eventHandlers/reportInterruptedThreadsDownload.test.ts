import DownloadInterrupted from '#domain/events/DownloadInterrupted'
import ThreadsDownloadFailed from '#domain/events/ThreadsDownloadFailed'
import { DownloadRecordNotFound } from '#domain/repositories/downloadRecord'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import Platform from '#enums/platform'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { MockDownloadRecordRepo } from '#mocks/repositories/downloadRecord'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { generateDownloadRecord } from '#utils/test/downloadRecord'
import { reportInterruptedThreadsDownload } from './reportInterruptedThreadsDownload'

describe('reportInterruptedThreadsDownload', () => {
  const publisher = new MockEventPublisher()
  const recordRepo = new MockDownloadRecordRepo()

  afterEach(() => jest.restoreAllMocks())

  const threadsRecord = () =>
    generateDownloadRecord({
      downloadId: 1,
      platform: Platform.Threads,
      tweetInfo: new TweetInfo({ tweetId: 'DfaNgswkQPG', screenName: 'zuck' }),
    })

  it('reports the post and drops the record', async () => {
    jest
      .spyOn(recordRepo, 'getById')
      .mockResolvedValue(toSuccessResult(threadsRecord()))
    const remove = jest
      .spyOn(recordRepo, 'removeById')
      .mockResolvedValue(undefined)
    const publish = jest.spyOn(publisher, 'publish')

    await reportInterruptedThreadsDownload(recordRepo)(
      new DownloadInterrupted(1, 'NETWORK_FAILED'),
      publisher
    )

    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'threads:download:failed',
        shortcode: 'DfaNgswkQPG',
        username: 'zuck',
      })
    )
    expect(publish.mock.calls[0][0]).toBeInstanceOf(ThreadsDownloadFailed)
    // The Threads notification cannot retry, so nothing else would clean it.
    expect(remove).toHaveBeenCalledWith(1)
  })

  it.each([
    {
      name: 'the user canceled the download',
      reason: 'USER_CANCELED',
      record: threadsRecord(),
    },
    { name: 'the record is lost', reason: 'NETWORK_FAILED', record: undefined },
    {
      name: 'the download is from X',
      reason: 'NETWORK_FAILED',
      record: generateDownloadRecord({ platform: Platform.X }),
    },
  ])('does nothing when $name', async ({ reason, record }) => {
    jest
      .spyOn(recordRepo, 'getById')
      .mockResolvedValue(
        record
          ? toSuccessResult(record)
          : toErrorResult(new DownloadRecordNotFound(1))
      )
    const remove = jest.spyOn(recordRepo, 'removeById')
    const publish = jest.spyOn(publisher, 'publish')

    await reportInterruptedThreadsDownload(recordRepo)(
      new DownloadInterrupted(1, reason),
      publisher
    )

    expect(publish).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })
})
