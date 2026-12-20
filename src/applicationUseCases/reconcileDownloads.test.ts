/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { DeliveryJob, makeDeliveryAssetKey } from '#domain/entities/deliveryJob'
import type { DownloadItem } from '#domain/repositories/download'
import { DownloadConfig } from '#domain/valueObjects/downloadConfig'
import { DownloadRecord } from '#domain/valueObjects/downloadRecord'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import ConflictAction from '#enums/ConflictAction'
import {
  DeliveryJobStatus,
  MediaFileDeliveryStatus,
} from '#enums/deliveryStatus'
import { DownloadErrorCategory } from '#enums/downloadErrorCategory'
import DownloadInterruptReason from '#enums/downloadInterruptReason'
import MediaType from '#enums/mediaType'
import Platform from '#enums/platform'
import { DownloadScheduler } from '#infra/delivery/downloadScheduler'
import { RetryScheduler } from '#infra/delivery/retryScheduler'
import { MockTweetResponseCache } from '#mocks/caches/tweetResponseCache'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { InMemoryDeliveryJobRepository } from '#mocks/repositories/deliveryJob'
import { MockDownloadRepo } from '#mocks/repositories/download'
import { MockDownloadHistoryRepository } from '#mocks/repositories/downloadHistory'
import { MockDownloadRecordRepo } from '#mocks/repositories/downloadRecord'
import { MockDownloadSettingsRepository } from '#mocks/repositories/downloadSettings'
import { MockFeatureSettingsRepository } from '#mocks/repositories/fetureSettings'
import { MockFilenameSettingRepository } from '#mocks/repositories/filenameSetting'
import { MockDownloadMediaFile } from '#mocks/useCases/downloadMediaFile'
import { MockFetchTweetSolution } from '#mocks/useCases/fetchTweetSolution'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { DeliveryCoordinator } from './deliveryCoordinator'
import { ReconcileDownloads } from './reconcileDownloads'

const makeUnsettledJob = (postId = '200') =>
  DeliveryJob.create({
    platform: Platform.X,
    postId,
    screenName: 'bob',
    items: [
      {
        assetKey: makeDeliveryAssetKey('image', 1),
        url: 'https://pbs.twimg.com/media/1.jpg',
        filename: 'bob_200_1.jpg',
        mediaType: 'image',
      },
    ],
    historyDraft: {
      platform: Platform.X,
      postId,
      tweetUser: { userId: 'u2', displayName: 'Bob', screenName: 'bob' },
      mediaType: MediaType.Image,
      hashtags: [],
      tweetTime: new Date('2026-01-01T00:00:00Z'),
    },
  })

describe('ReconcileDownloads', () => {
  const now = 1_700_000_000_000
  let deliveryJobRepo: InMemoryDeliveryJobRepository
  let downloadHistoryRepo: MockDownloadHistoryRepository
  let downloadRecordRepo: MockDownloadRecordRepo
  let downloadRepo: MockDownloadRepo
  let eventPublisher: MockEventPublisher
  let downloadScheduler: DownloadScheduler
  let retryScheduler: RetryScheduler
  let coordinator: DeliveryCoordinator
  let reconcile: ReconcileDownloads
  let records: Map<number, DownloadRecord>

  beforeEach(() => {
    records = new Map()
    deliveryJobRepo = new InMemoryDeliveryJobRepository()
    downloadHistoryRepo = new MockDownloadHistoryRepository()
    downloadRecordRepo = new MockDownloadRecordRepo()
    downloadRepo = new MockDownloadRepo()
    eventPublisher = new MockEventPublisher()
    downloadScheduler = new DownloadScheduler()
    retryScheduler = new RetryScheduler({
      onDue: async () => undefined,
      createAlarm: jest.fn(async () => undefined),
      now: () => now,
    })

    jest.spyOn(downloadHistoryRepo, 'save').mockResolvedValue(undefined)
    jest.spyOn(downloadRecordRepo, 'getById').mockImplementation(async id => {
      const rec = records.get(id)
      return rec ? toSuccessResult(rec) : toErrorResult(new Error('not found'))
    })
    jest
      .spyOn(downloadRecordRepo, 'getAll')
      .mockImplementation(async () =>
        toSuccessResult(Array.from(records.values()))
      )
    jest
      .spyOn(downloadRecordRepo, 'removeById')
      .mockImplementation(async id => {
        records.delete(id)
        return undefined
      })

    coordinator = new DeliveryCoordinator({
      deliveryJobRepo,
      downloadHistoryRepo,
      downloadRecordRepo,
      downloadRepo,
      downloadSettingsRepo: new MockDownloadSettingsRepository(),
      featureSettingsRepo: new MockFeatureSettingsRepository(),
      filenameSettingRepo: new MockFilenameSettingRepository(),
      tweetCacheRepo: new MockTweetResponseCache(),
      solutionProvider: () => new MockFetchTweetSolution(),
      downloaderBuilder: () => {
        const d = new MockDownloadMediaFile()
        jest.spyOn(d, 'process').mockResolvedValue(undefined)
        return d
      },
      eventPublisher,
      downloadScheduler,
      retryScheduler,
      now: () => now,
    })

    reconcile = new ReconcileDownloads({
      deliveryJobRepo,
      downloadRecordRepo,
      downloadRepo,
      deliveryCoordinator: coordinator,
      downloadScheduler,
      retryScheduler,
      eventPublisher,
      now: () => now,
    })
  })

  afterEach(() => {
    retryScheduler.clear()
    jest.restoreAllMocks()
  })

  it.each<{
    name: string
    browserItem: DownloadItem | undefined
    verify: () => Promise<void>
  }>([
    {
      name: 'completes job and writes history when browser item completed with fileSize > 0',
      browserItem: {
        id: 700,
        filename: 'bob_200_1.jpg',
        fileSize: 8192,
        url: 'https://pbs.twimg.com/media/1.jpg',
        state: 'complete',
      },
      verify: async () => {
        expect(downloadHistoryRepo.save).toHaveBeenCalledTimes(1)
        expect((await deliveryJobRepo.getById('200')).value).toBeUndefined()
      },
    },
    {
      name: 'schedules retry when browser item completed with fileSize === 0',
      browserItem: {
        id: 700,
        filename: 'bob_200_1.jpg',
        fileSize: 0,
        bytesReceived: 0,
        url: 'https://pbs.twimg.com/media/1.jpg',
        state: 'complete',
      },
      verify: async () => {
        expect(downloadHistoryRepo.save).not.toHaveBeenCalled()
        const job = (await deliveryJobRepo.getById('200')).value
        expect(job?.getAsset('image:1')?.status).toBe(
          MediaFileDeliveryStatus.Retrying
        )
      },
    },
    {
      name: 'handles interrupted transient error by scheduling backoff',
      browserItem: {
        id: 700,
        filename: 'bob_200_1.jpg',
        fileSize: 0,
        url: 'https://pbs.twimg.com/media/1.jpg',
        state: 'interrupted',
        error: DownloadInterruptReason.NetworkDisconnected,
      },
      verify: async () => {
        const job = (await deliveryJobRepo.getById('200')).value
        expect(job?.getAsset('image:1')?.status).toBe(
          MediaFileDeliveryStatus.Retrying
        )
      },
    },
    {
      name: 'fails immediately on interrupted FILE_NO_SPACE',
      browserItem: {
        id: 700,
        filename: 'bob_200_1.jpg',
        fileSize: 0,
        url: 'https://pbs.twimg.com/media/1.jpg',
        state: 'interrupted',
        error: DownloadInterruptReason.FileNoSpace,
      },
      verify: async () => {
        const job = (await deliveryJobRepo.getById('200')).value
        expect(job?.status).toBe(DeliveryJobStatus.Failed)
        expect(job?.getAsset('image:1')?.lastErrorCategory).toBe(
          DownloadErrorCategory.UnrecoverableLocal
        )
      },
    },
    {
      name: 'tracks in_progress download in scheduler without failing it',
      browserItem: {
        id: 700,
        filename: 'bob_200_1.jpg',
        fileSize: -1,
        url: 'https://pbs.twimg.com/media/1.jpg',
        state: 'in_progress',
      },
      verify: async () => {
        const job = (await deliveryJobRepo.getById('200')).value
        expect(job?.status).toBe(DeliveryJobStatus.Downloading)
        expect(downloadScheduler.getStats().activeGlobal).toBe(1)
      },
    },
    {
      name: 'marks missing browser download as ORPHANED_DOWNLOAD failure',
      browserItem: undefined,
      verify: async () => {
        const job = (await deliveryJobRepo.getById('200')).value
        expect(job?.status).toBe(DeliveryJobStatus.Failed)
        expect(job?.getAsset('image:1')?.lastErrorReason).toBe(
          DownloadInterruptReason.OrphanedDownload
        )
      },
    },
  ])('reconciles Downloading asset: $name', async ({ browserItem, verify }) => {
    const job = makeUnsettledJob('200')
    job.markAssetDownloading('image:1', 700)
    await deliveryJobRepo.save(job)
    jest.spyOn(downloadRepo, 'getById').mockResolvedValue(browserItem)

    await reconcile.process()

    await verify()
  })

  it('triggers overdue Retrying assets immediately and reschedules future Retrying assets', async () => {
    const overdueJob = makeUnsettledJob('301')
    overdueJob.markAssetRetrying('image:1', {
      nextRetryAt: now - 5_000,
      errorCategory: DownloadErrorCategory.TransientNetwork,
      errorReason: 'NETWORK_TIMEOUT',
      incrementTransientRetry: true,
    })
    await deliveryJobRepo.save(overdueJob)

    const futureJob = makeUnsettledJob('302')
    futureJob.markAssetRetrying('image:1', {
      nextRetryAt: now + 10_000,
      errorCategory: DownloadErrorCategory.TransientNetwork,
      errorReason: 'NETWORK_TIMEOUT',
      incrementTransientRetry: true,
    })
    await deliveryJobRepo.save(futureJob)

    const processDueSpy = jest.spyOn(coordinator, 'processDueRetries')
    const scheduleSpy = jest.spyOn(retryScheduler, 'schedule')

    await reconcile.process()

    expect(processDueSpy).toHaveBeenCalledWith(now)
    expect(scheduleSpy).toHaveBeenCalledWith(now + 10_000)
  })

  it('re-enqueues Queued assets left pending before SW suspension', async () => {
    const queuedJob = makeUnsettledJob('303')
    await deliveryJobRepo.save(queuedJob)
    const requeueSpy = jest.spyOn(coordinator, 'requeueAsset')

    await reconcile.process()

    expect(requeueSpy).toHaveBeenCalledWith('303', 'image:1')
  })

  it('cleans up orphaned DownloadRecord entries missing from browser downloads', async () => {
    records.set(
      999,
      new DownloadRecord({
        downloadId: 999,
        platform: Platform.X,
        tweetInfo: new TweetInfo({ tweetId: '999', screenName: 'ghost' }),
        downloadConfig: new DownloadConfig({
          url: 'https://pbs.twimg.com/ghost.jpg',
          filename: 'ghost.jpg',
          saveAs: false,
          conflictAction: ConflictAction.Overwrite,
        }),
        recordedAt: new Date(now),
      })
    )
    jest.spyOn(downloadRepo, 'getById').mockResolvedValue(undefined)

    await reconcile.process()

    expect(records.has(999)).toBe(false)
  })
})
