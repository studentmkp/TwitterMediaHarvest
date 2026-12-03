import DownloadInterrupted from '#domain/events/DownloadInterrupted'
import { DownloadRecordNotFound } from '#domain/repositories/downloadRecord'
import DownloadInterruptReason from '#enums/downloadInterruptReason'
import Platform from '#enums/platform'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { MockDownloadRecordRepo } from '#mocks/repositories/downloadRecord'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { generateDownloadRecord } from '#utils/test/downloadRecord'
import { publishDownloadFailed } from './publishDownloadFailed'

afterEach(() => jest.restoreAllMocks())

describe('unit test for publish download failed handler', () => {
  const makeRecord = (platform: Platform) =>
    generateDownloadRecord({ downloadId: 1, platform })

  it.each([
    {
      reason: 'USER_CANCELED',
      ignoredReasons: [DownloadInterruptReason.UserCanceled],
    },
    {
      reason: 'USER_SHUTDOWN',
      ignoredReasons: [DownloadInterruptReason.UserCanceled, 'USER_SHUTDOWN'],
    },
  ])(
    'skips reason $reason when it is ignored',
    async ({ reason, ignoredReasons }) => {
      const publisher = new MockEventPublisher()
      const publish = jest.spyOn(publisher, 'publish')
      const recordRepo = new MockDownloadRecordRepo()
      const getById = jest.spyOn(recordRepo, 'getById')

      const handle = publishDownloadFailed(recordRepo, { ignoredReasons })
      await handle(new DownloadInterrupted(1, reason), publisher)

      expect(getById).not.toHaveBeenCalled()
      expect(publish).not.toHaveBeenCalled()
    }
  )

  it.each([
    { name: 'the record is lost', record: undefined },
    // Reported by `reportInterruptedThreadsDownload`.
    { name: 'the download is from Threads', record: Platform.Threads },
  ])('publishes nothing when $name', async ({ record }) => {
    const publisher = new MockEventPublisher()
    const publish = jest.spyOn(publisher, 'publish')
    const recordRepo = new MockDownloadRecordRepo()
    jest
      .spyOn(recordRepo, 'getById')
      .mockResolvedValue(
        record
          ? toSuccessResult(makeRecord(record))
          : toErrorResult(new DownloadRecordNotFound(1))
      )
    const remove = jest.spyOn(recordRepo, 'removeById')

    const handle = publishDownloadFailed(recordRepo, { ignoredReasons: [] })
    await handle(new DownloadInterrupted(1, 'NETWORK_FAILED'), publisher)

    expect(publish).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it('publishes the failed X download with what its record holds', async () => {
    const publisher = new MockEventPublisher()
    const publish = jest.spyOn(publisher, 'publish')
    const record = makeRecord(Platform.X)
    const recordRepo = new MockDownloadRecordRepo()
    jest.spyOn(recordRepo, 'getById').mockResolvedValue(toSuccessResult(record))
    // The record is kept for the retry button of the failure notification.
    const remove = jest.spyOn(recordRepo, 'removeById')

    const handle = publishDownloadFailed(recordRepo, {
      ignoredReasons: [DownloadInterruptReason.UserCanceled],
    })
    await handle(new DownloadInterrupted(1, 'NETWORK_FAILED'), publisher)

    expect(publish).toHaveBeenCalledTimes(1)
    const published = publish.mock.calls[0][0] as DownloadFailedEvent
    expect(published).toMatchObject({
      name: 'download:status:failed',
      downloadId: 1,
      reason: 'NETWORK_FAILED',
    })
    expect(published.tweetInfo).toBe(record.mapBy(props => props.tweetInfo))
    expect(published.downloadConfig).toBe(
      record.mapBy(props => props.downloadConfig)
    )
    expect(remove).not.toHaveBeenCalled()
  })
})
