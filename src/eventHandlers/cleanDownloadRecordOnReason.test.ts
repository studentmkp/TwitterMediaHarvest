import DownloadInterrupted from '#domain/events/DownloadInterrupted'
import DownloadInterruptReason from '#enums/downloadInterruptReason'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { MockDownloadRecordRepo } from '#mocks/repositories/downloadRecord'
import { cleanDownloadRecordOnReason } from './cleanDownloadRecordOnReason'

afterEach(() => jest.restoreAllMocks())

describe('unit test for clean download record on reason handler', () => {
  const publisher = new MockEventPublisher()
  const reasons = [DownloadInterruptReason.UserCanceled]

  it('removes the record when the reason is listed', async () => {
    const repo = new MockDownloadRecordRepo()
    const removeById = jest
      .spyOn(repo, 'removeById')
      .mockResolvedValue(undefined)

    const handle = cleanDownloadRecordOnReason(repo, reasons)
    await handle(new DownloadInterrupted(1, 'USER_CANCELED'), publisher)

    expect(removeById).toHaveBeenCalledWith(1)
  })

  it('keeps the record when the reason is not listed', async () => {
    const repo = new MockDownloadRecordRepo()
    const removeById = jest.spyOn(repo, 'removeById')

    const handle = cleanDownloadRecordOnReason(repo, reasons)
    await handle(new DownloadInterrupted(1, 'NETWORK_FAILED'), publisher)

    expect(removeById).not.toHaveBeenCalled()
  })
})
