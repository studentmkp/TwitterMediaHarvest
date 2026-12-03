import DownloadInterrupted from '#domain/events/DownloadInterrupted'
import { DownloadRecordNotFound } from '#domain/repositories/downloadRecord'
import Platform from '#enums/platform'
import { getNotifier } from '#infra/browserNotifier'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { MockDownloadRecordRepo } from '#mocks/repositories/downloadRecord'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { generateDownloadRecord } from '#utils/test/downloadRecord'
import { notifyDownloadInterrupted } from './notifyDownloadInterrupted'
import { i18n } from 'webextension-polyfill'

afterEach(() => jest.resetAllMocks())

describe('unit test for notify download interrupted handler', () => {
  const publisher = new MockEventPublisher()

  it('can ignore user cancel event', async () => {
    const notifier = getNotifier()
    const mockRecordRepo = new MockDownloadRecordRepo()
    const mockNotify = jest.spyOn(notifier, 'notify')

    const handle = notifyDownloadInterrupted(notifier, mockRecordRepo)
    const event = new DownloadInterrupted(1, 'USER_CANCELED')

    await handle(event, publisher)
    expect(mockNotify).not.toHaveBeenCalled()
  })

  it('do nothing if the record is lost', async () => {
    const notifier = getNotifier()
    const mockRecordRepo = new MockDownloadRecordRepo()
    jest
      .spyOn(mockRecordRepo, 'getById')
      .mockResolvedValue(toErrorResult(new DownloadRecordNotFound(1)))
    const mockNotify = jest.spyOn(notifier, 'notify')

    const handle = notifyDownloadInterrupted(notifier, mockRecordRepo)
    const event = new DownloadInterrupted(1, 'NETWORK_FAILED')

    await handle(event, publisher)
    expect(mockNotify).not.toHaveBeenCalled()
  })

  const makeRecord = (platform: Platform) =>
    generateDownloadRecord({ downloadId: 1, platform })

  it('notifies an interrupted X download with the download notification', async () => {
    const notifier = getNotifier()
    const mockRecordRepo = new MockDownloadRecordRepo()
    jest
      .spyOn(mockRecordRepo, 'getById')
      .mockResolvedValue(toSuccessResult(makeRecord(Platform.X)))
    jest.spyOn(i18n, 'getMessage').mockImplementation(msg => msg)
    const mockNotify = jest.spyOn(notifier, 'notify')
    const mockPublish = jest.spyOn(publisher, 'publish')

    const handle = notifyDownloadInterrupted(notifier, mockRecordRepo)
    const event = new DownloadInterrupted(1, 'NETWORK_FAILED')

    await handle(event, publisher)
    expect(mockNotify).toHaveBeenCalledWith('download_1', expect.anything())
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it('leaves an interrupted Threads download alone', async () => {
    const notifier = getNotifier()
    const mockRecordRepo = new MockDownloadRecordRepo()
    jest
      .spyOn(mockRecordRepo, 'getById')
      .mockResolvedValue(toSuccessResult(makeRecord(Platform.Threads)))
    const mockRemove = jest.spyOn(mockRecordRepo, 'removeById')
    const mockNotify = jest.spyOn(notifier, 'notify')
    const mockPublish = jest.spyOn(publisher, 'publish')

    const handle = notifyDownloadInterrupted(notifier, mockRecordRepo)
    const event = new DownloadInterrupted(1, 'NETWORK_FAILED')

    await handle(event, publisher)
    expect(mockNotify).not.toHaveBeenCalled()
    expect(mockPublish).not.toHaveBeenCalled()
    expect(mockRemove).not.toHaveBeenCalled()
  })
})
