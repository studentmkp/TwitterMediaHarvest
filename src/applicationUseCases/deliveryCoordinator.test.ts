/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import {
  type MediaFileDeliveryItemInit,
  makeDeliveryAssetKey,
} from '#domain/entities/deliveryJob'
import BrowserDownloadDispatchFailed from '#domain/events/BrowserDownloadDispatchFailed'
import BrowserDownloadDispatched from '#domain/events/BrowserDownloadDispatched'
import DeliveryJobStatusChanged from '#domain/events/DeliveryJobStatusChanged'
import DownloadCompleted from '#domain/events/DownloadCompleted'
import DownloadInterrupted from '#domain/events/DownloadInterrupted'
import { DownloadConfig } from '#domain/valueObjects/downloadConfig'
import { DownloadRecord } from '#domain/valueObjects/downloadRecord'
import { Tweet } from '#domain/valueObjects/tweet'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import { TweetMedia } from '#domain/valueObjects/tweetMedia'
import { TweetUser } from '#domain/valueObjects/tweetUser'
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

const flushAsync = async () => {
  await new Promise(resolve => setTimeout(resolve, 10))
}

const makeItems = (count: number): MediaFileDeliveryItemInit[] =>
  Array.from({ length: count }, (_, idx) => ({
    assetKey: makeDeliveryAssetKey('image', idx + 1),
    url: `https://pbs.twimg.com/media/img_${idx + 1}.jpg`,
    filename: `alice_100_${idx + 1}.jpg`,
    mediaType: 'image',
  }))

const makeHistoryDraft = (platform: Platform = Platform.X, postId = '100') => ({
  platform,
  postId,
  tweetUser: {
    userId: 'u1',
    displayName: 'Alice',
    screenName: 'alice',
  },
  mediaType: MediaType.Image,
  hashtags: ['art'],
  thumbnail: 'https://pbs.twimg.com/media/img_1.jpg?name=thumb',
  tweetTime: new Date('2026-01-01T00:00:00Z'),
})

describe('DeliveryCoordinator', () => {
  let deliveryJobRepo: InMemoryDeliveryJobRepository
  let downloadHistoryRepo: MockDownloadHistoryRepository
  let downloadRecordRepo: MockDownloadRecordRepo
  let downloadRepo: MockDownloadRepo
  let downloadSettingsRepo: MockDownloadSettingsRepository
  let featureSettingsRepo: MockFeatureSettingsRepository
  let filenameSettingRepo: MockFilenameSettingRepository
  let tweetCacheRepo: MockTweetResponseCache
  let solution: MockFetchTweetSolution
  let eventPublisher: MockEventPublisher
  let downloadScheduler: DownloadScheduler
  let retryScheduler: RetryScheduler
  let invalidateNativeTweetCache: jest.Mock
  let currentNow: number
  let nextDownloadId: number
  let records: Map<number, DownloadRecord>
  let dispatchedUrls: { assetKey?: string; url: string; downloadId: number }[]
  let coordinator: DeliveryCoordinator

  beforeEach(() => {
    currentNow = 1_700_000_000_000
    nextDownloadId = 1000
    records = new Map()
    dispatchedUrls = []

    deliveryJobRepo = new InMemoryDeliveryJobRepository()
    downloadHistoryRepo = new MockDownloadHistoryRepository()
    downloadRecordRepo = new MockDownloadRecordRepo()
    downloadRepo = new MockDownloadRepo()
    downloadSettingsRepo = new MockDownloadSettingsRepository()
    featureSettingsRepo = new MockFeatureSettingsRepository()
    filenameSettingRepo = new MockFilenameSettingRepository()
    tweetCacheRepo = new MockTweetResponseCache()
    solution = new MockFetchTweetSolution()
    eventPublisher = new MockEventPublisher()
    downloadScheduler = new DownloadScheduler({
      maxConcurrentPerHost: 4,
      maxConcurrentGlobal: 6,
    })
    invalidateNativeTweetCache = jest.fn(async () => true)

    retryScheduler = new RetryScheduler({
      onDue: async () => await coordinator.processDueRetries(currentNow),
      createAlarm: jest.fn(async () => undefined),
      now: () => currentNow,
    })

    jest.spyOn(downloadHistoryRepo, 'save').mockResolvedValue(undefined)
    jest.spyOn(downloadRecordRepo, 'save').mockImplementation(async rec => {
      records.set(
        rec.mapBy(p => p.downloadId),
        rec
      )
      return undefined
    })
    jest.spyOn(downloadRecordRepo, 'getById').mockImplementation(async id => {
      const rec = records.get(id)
      return rec ? toSuccessResult(rec) : toErrorResult(new Error('not found'))
    })
    jest
      .spyOn(downloadRecordRepo, 'removeById')
      .mockImplementation(async id => {
        records.delete(id)
        return undefined
      })
    jest.spyOn(downloadRepo, 'getById').mockImplementation(async id => ({
      id,
      filename: `file_${id}.jpg`,
      fileSize: 4096,
      url: 'https://pbs.twimg.com/media/file.jpg',
      state: 'complete',
    }))

    coordinator = new DeliveryCoordinator({
      deliveryJobRepo,
      downloadHistoryRepo,
      downloadRecordRepo,
      downloadRepo,
      downloadSettingsRepo,
      featureSettingsRepo,
      filenameSettingRepo,
      tweetCacheRepo,
      solutionProvider: () => solution,
      invalidateNativeTweetCache,
      downloaderBuilder: params => {
        const downloader = new MockDownloadMediaFile()
        jest.spyOn(downloader, 'process').mockImplementation(async cmd => {
          const dlId = nextDownloadId++
          const url = cmd.target.mapBy(p => p.url)
          const filename = cmd.target.mapBy(p => p.filename)
          dispatchedUrls.push({
            assetKey: cmd.assetKey,
            url,
            downloadId: dlId,
          })
          const cfg = new DownloadConfig({
            url,
            filename,
            saveAs: params.shouldPrompt,
            conflictAction: ConflictAction.Overwrite,
          })
          const evt = new BrowserDownloadDispatched({
            id: dlId,
            config: cfg,
            tweetInfo: params.targetTweet,
            platform: params.platform,
            jobId: cmd.jobId,
            assetKey: cmd.assetKey,
          })
          downloader.events = [evt]
          records.set(
            dlId,
            new DownloadRecord({
              downloadId: dlId,
              platform: params.platform,
              tweetInfo: params.targetTweet,
              downloadConfig: cfg,
              recordedAt: new Date(currentNow),
              jobId: cmd.jobId,
              assetKey: cmd.assetKey,
            })
          )
          await coordinator.onDownloadDispatched(evt)
        })
        return downloader
      },
      eventPublisher,
      downloadScheduler,
      retryScheduler,
      now: () => currentNow,
    })
  })

  afterEach(() => {
    retryScheduler.clear()
    jest.restoreAllMocks()
  })

  it('tracks 4-image partial failure, omits history until all complete, and selectively retries only failed asset', async () => {
    const published: IDomainEvent[] = []
    jest.spyOn(eventPublisher, 'publish').mockImplementation(async evt => {
      published.push(evt)
    })

    const status = await coordinator.startOrResumeJob({
      platform: Platform.X,
      postId: '100',
      screenName: 'alice',
      items: makeItems(4),
      historyDraft: makeHistoryDraft(),
    })
    await flushAsync()

    expect(status).toBe(DeliveryJobStatus.Downloading)
    expect(dispatchedUrls).toHaveLength(4)
    expect(downloadHistoryRepo.save).not.toHaveBeenCalled()

    // Assets 1, 2, 4 succeed; asset 3 fails with unrecoverable error (or terminal failure)
    await coordinator.onDownloadCompleted(new DownloadCompleted(1000))
    await coordinator.onDownloadCompleted(new DownloadCompleted(1001))
    await coordinator.onDownloadInterrupted(
      new DownloadInterrupted(1002, DownloadInterruptReason.FileNoSpace)
    )
    await coordinator.onDownloadCompleted(new DownloadCompleted(1003))

    expect(downloadHistoryRepo.save).not.toHaveBeenCalled()
    const { value: partialJob } = await deliveryJobRepo.getById('100')
    expect(partialJob?.status).toBe(DeliveryJobStatus.PartialFailed)
    expect(partialJob?.completedCount).toBe(3)
    expect(partialJob?.failedCount).toBe(1)

    const partialEvent = published.find(
      (e): e is DeliveryJobStatusChanged =>
        e instanceof DeliveryJobStatusChanged &&
        e.status === DeliveryJobStatus.PartialFailed
    )
    expect(partialEvent).toBeDefined()
    expect(partialEvent?.completedCount).toBe(3)
    expect(partialEvent?.totalCount).toBe(4)

    // Retry the PartialFailed post: ONLY image:3 should be re-dispatched
    dispatchedUrls.length = 0
    await coordinator.startOrResumeJob({
      platform: Platform.X,
      postId: '100',
      screenName: 'alice',
      items: makeItems(4),
      historyDraft: makeHistoryDraft(),
    })
    await flushAsync()

    expect(dispatchedUrls).toHaveLength(1)
    expect(dispatchedUrls[0].assetKey).toBe('image:3')

    // Now asset 3 completes -> history written and job cleaned up
    await coordinator.onDownloadCompleted(
      new DownloadCompleted(dispatchedUrls[0].downloadId)
    )

    expect(downloadHistoryRepo.save).toHaveBeenCalledTimes(1)
    expect((await deliveryJobRepo.getById('100')).value).toBeUndefined()
    expect(
      published.some(
        e =>
          e instanceof DeliveryJobStatusChanged &&
          e.status === DeliveryJobStatus.Completed
      )
    ).toBe(true)
  })

  it('silently retries transient network errors with 2s -> 6s -> 18s backoff and notifies only when exhausted', async () => {
    const published: IDomainEvent[] = []
    jest.spyOn(eventPublisher, 'publish').mockImplementation(async evt => {
      published.push(evt)
    })
    const scheduleSpy = jest.spyOn(retryScheduler, 'schedule')

    await coordinator.startOrResumeJob({
      platform: Platform.X,
      postId: '100',
      screenName: 'alice',
      items: makeItems(1),
      historyDraft: makeHistoryDraft(),
    })
    await flushAsync()

    // Attempt 1 fails -> backoff 2s
    await coordinator.onDownloadInterrupted(
      new DownloadInterrupted(
        dispatchedUrls[0].downloadId,
        DownloadInterruptReason.NetworkTimeout
      )
    )
    expect(published).toHaveLength(0)
    expect(scheduleSpy).toHaveBeenLastCalledWith(currentNow + 2_000)

    // Advance 2s -> retry 1 dispatches & fails -> backoff 6s
    currentNow += 2_000
    await coordinator.processDueRetries(currentNow)
    await flushAsync()
    await coordinator.onDownloadInterrupted(
      new DownloadInterrupted(
        dispatchedUrls[1].downloadId,
        DownloadInterruptReason.NetworkDisconnected
      )
    )
    expect(published).toHaveLength(0)
    expect(scheduleSpy).toHaveBeenLastCalledWith(currentNow + 6_000)

    // Advance 6s -> retry 2 dispatches & fails -> backoff 18s
    currentNow += 6_000
    await coordinator.processDueRetries(currentNow)
    await flushAsync()
    await coordinator.onDownloadInterrupted(
      new DownloadInterrupted(
        dispatchedUrls[2].downloadId,
        DownloadInterruptReason.NetworkFailed
      )
    )
    expect(published).toHaveLength(0)
    expect(scheduleSpy).toHaveBeenLastCalledWith(currentNow + 18_000)

    // Advance 18s -> retry 3 dispatches & fails -> budget exhausted -> terminal Failed
    currentNow += 18_000
    await coordinator.processDueRetries(currentNow)
    await flushAsync()
    await coordinator.onDownloadInterrupted(
      new DownloadInterrupted(
        dispatchedUrls[3].downloadId,
        DownloadInterruptReason.NetworkFailed
      )
    )

    expect(published).toHaveLength(1)
    expect(published[0]).toBeInstanceOf(DeliveryJobStatusChanged)
    expect((published[0] as DeliveryJobStatusChanged).status).toBe(
      DeliveryJobStatus.Failed
    )
  })

  it('invalidates both caches and fetches fresh media URL on X 403 / SERVER_FORBIDDEN', async () => {
    const removeCacheSpy = jest
      .spyOn(tweetCacheRepo, 'remove')
      .mockResolvedValue(undefined)
    jest.spyOn(tweetCacheRepo, 'save').mockResolvedValue(undefined)

    const freshTweet = Tweet.create({
      id: '100',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      content: 'fresh',
      hashtags: [],
      user: TweetUser.create({
        userId: 'u1',
        displayName: 'Alice',
        screenName: 'alice',
        isProtected: false,
      }),
      images: [
        TweetMedia.create({
          index: 0,
          type: 'photo',
          url: 'https://pbs.twimg.com/media/img_1_fresh.jpg',
          available: true,
        }),
      ],
      videos: [],
    })
    const solutionSpy = jest
      .spyOn(solution, 'process')
      .mockResolvedValueOnce(toSuccessResult(freshTweet))

    await coordinator.startOrResumeJob({
      platform: Platform.X,
      postId: '100',
      screenName: 'alice',
      items: makeItems(1),
      historyDraft: makeHistoryDraft(),
    })
    await flushAsync()

    await coordinator.onDownloadInterrupted(
      new DownloadInterrupted(
        dispatchedUrls[0].downloadId,
        DownloadInterruptReason.ServerForbidden
      )
    )
    await flushAsync()

    expect(removeCacheSpy).toHaveBeenCalledWith('100')
    expect(invalidateNativeTweetCache).toHaveBeenCalledWith('100')
    expect(solutionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tweetId: '100', bypassCache: true })
    )
    expect(dispatchedUrls).toHaveLength(2)
    expect(dispatchedUrls[1].url).toContain('img_1_fresh')

    await coordinator.onDownloadCompleted(
      new DownloadCompleted(dispatchedUrls[1].downloadId)
    )
    expect(downloadHistoryRepo.save).toHaveBeenCalledTimes(1)
  })

  it('treats 0-byte completed download as EMPTY_FILE transient failure instead of Completed', async () => {
    jest.spyOn(downloadRepo, 'getById').mockResolvedValueOnce({
      id: 1000,
      filename: 'empty.jpg',
      fileSize: 0,
      bytesReceived: 0,
      url: 'https://pbs.twimg.com/media/img_1.jpg',
      state: 'complete',
    })

    await coordinator.startOrResumeJob({
      platform: Platform.X,
      postId: '100',
      screenName: 'alice',
      items: makeItems(1),
      historyDraft: makeHistoryDraft(),
    })
    await flushAsync()

    await coordinator.onDownloadCompleted(new DownloadCompleted(1000))

    expect(downloadHistoryRepo.save).not.toHaveBeenCalled()
    const { value: job } = await deliveryJobRepo.getById('100')
    expect(job?.status).toBe(DeliveryJobStatus.Downloading)
    expect(job?.getAsset('image:1')?.status).toBe(
      MediaFileDeliveryStatus.Retrying
    )
    expect(job?.getAsset('image:1')?.lastErrorReason).toBe(
      DownloadInterruptReason.EmptyFile
    )
  })

  it('handles MediaPipeline dispatch failure with HTTP 410 by refreshing URL', async () => {
    jest.spyOn(tweetCacheRepo, 'remove').mockResolvedValue(undefined)
    jest.spyOn(tweetCacheRepo, 'save').mockResolvedValue(undefined)
    const freshTweet = Tweet.create({
      id: '100',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      content: '',
      hashtags: [],
      user: TweetUser.create({
        userId: 'u1',
        displayName: 'Alice',
        screenName: 'alice',
        isProtected: false,
      }),
      images: [
        TweetMedia.create({
          index: 0,
          type: 'photo',
          url: 'https://pbs.twimg.com/media/refreshed_410.jpg',
          available: true,
        }),
      ],
      videos: [],
    })
    jest
      .spyOn(solution, 'process')
      .mockResolvedValueOnce(toSuccessResult(freshTweet))

    await coordinator.startOrResumeJob({
      platform: Platform.X,
      postId: '100',
      screenName: 'alice',
      items: makeItems(1),
      historyDraft: makeHistoryDraft(),
    })
    await flushAsync()

    await coordinator.onDispatchFailed(
      new BrowserDownloadDispatchFailed({
        reason: new Error('Failed to fetch media (410)'),
        tweetInfo: new TweetInfo({ tweetId: '100', screenName: 'alice' }),
        jobId: '100',
        assetKey: 'image:1',
        platform: Platform.X,
        httpStatus: 410,
        isNetworkError: false,
      })
    )
    await flushAsync()

    expect(dispatchedUrls.at(-1)?.url).toContain('refreshed_410')
  })

  it('terminates immediately with 0 retries on FILE_NO_SPACE', async () => {
    const published: IDomainEvent[] = []
    jest.spyOn(eventPublisher, 'publish').mockImplementation(async evt => {
      published.push(evt)
    })

    await coordinator.startOrResumeJob({
      platform: Platform.X,
      postId: '100',
      screenName: 'alice',
      items: makeItems(1),
      historyDraft: makeHistoryDraft(),
    })
    await flushAsync()

    await coordinator.onDownloadInterrupted(
      new DownloadInterrupted(1000, DownloadInterruptReason.FileNoSpace)
    )

    expect(dispatchedUrls).toHaveLength(1)
    expect(published).toHaveLength(1)
    const evt = published[0] as DeliveryJobStatusChanged
    expect(evt.status).toBe(DeliveryJobStatus.Failed)
    expect(evt.lastErrorCategory).toBe(DownloadErrorCategory.UnrecoverableLocal)
    expect(evt.lastErrorReason).toBe(DownloadInterruptReason.FileNoSpace)
  })
})
