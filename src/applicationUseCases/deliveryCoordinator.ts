/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import {
  type DownloadFailureSignal,
  RetryDecisionAction,
  classifyDownloadError,
  decideRetryAction,
} from '#domain/delivery/errorTaxonomy'
import {
  type DeliveryHistoryDraft,
  DeliveryJob,
  DeliveryJobId,
  type MediaFileDeliveryItem,
  type MediaFileDeliveryItemInit,
  type MediaFileDeliveryTargetPatch,
  makeDeliveryAssetKey,
} from '#domain/entities/deliveryJob'
import type { DomainEventPublisher } from '#domain/eventPublisher'
import BrowserDownloadDispatched from '#domain/events/BrowserDownloadDispatched'
import DeliveryJobStatusChanged from '#domain/events/DeliveryJobStatusChanged'
import { tweetToAvailableTweetMediaFiles } from '#domain/factories/tweetToTweetMediaFiles'
import type { ICache } from '#domain/repositories/cache'
import type { IDeliveryJobRepository } from '#domain/repositories/deliveryJob'
import type {
  DownloadItem,
  IDownloadRepository,
} from '#domain/repositories/download'
import type { IDownloadHistoryRepository } from '#domain/repositories/downloadHistory'
import type { IDownloadRecordRepository } from '#domain/repositories/downloadRecord'
import type {
  ISettingsRepository,
  ISettingsVORepository,
} from '#domain/repositories/settings'
import type { DownloadMediaFileUseCaseBuilder } from '#domain/useCases/downloadMediaFile'
import {
  type FetchTweetSolution,
  type TransactionIdProvider,
  isTransactionIdConsumer,
} from '#domain/useCases/fetchTweetSolution'
import { DownloadTarget } from '#domain/valueObjects/downloadTarget'
import type { FilenameSetting } from '#domain/valueObjects/filenameSetting'
import { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import type { Tweet } from '#domain/valueObjects/tweet'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import type { TweetMediaFile } from '#domain/valueObjects/tweetMediaFile'
import {
  DeliveryJobStatus,
  MediaFileDeliveryStatus,
} from '#enums/deliveryStatus'
import { DownloadErrorCategory } from '#enums/downloadErrorCategory'
import DownloadInterruptReason from '#enums/downloadInterruptReason'
import Platform from '#enums/platform'
import type { DownloadScheduler } from '#infra/delivery/downloadScheduler'
import { KeyedMutex } from '#infra/delivery/keyedMutex'
import type { RetryScheduler } from '#infra/delivery/retryScheduler'
import type { DownloadSettings, FeatureSettings } from '#schema'
import { isErrorResult } from '#utils/result'

export type StartDeliveryJobParams = {
  platform: Platform
  postId: string
  screenName: string
  items: MediaFileDeliveryItemInit[]
  historyDraft: DeliveryHistoryDraft
  xTransactionIdProvider?: TransactionIdProvider
}

export type DeliveryCoordinatorDeps = {
  deliveryJobRepo: IDeliveryJobRepository
  downloadHistoryRepo: IDownloadHistoryRepository
  downloadRecordRepo: IDownloadRecordRepository
  downloadRepo: IDownloadRepository
  downloadSettingsRepo: ISettingsRepository<DownloadSettings>
  featureSettingsRepo: ISettingsRepository<FeatureSettings>
  filenameSettingRepo: ISettingsVORepository<FilenameSetting>
  tweetCacheRepo: ICache<Tweet>
  solutionProvider: () => FetchTweetSolution
  invalidateNativeTweetCache?: (tweetId: string) => Promise<unknown>
  downloaderBuilder: DownloadMediaFileUseCaseBuilder
  eventPublisher: DomainEventPublisher
  downloadScheduler: DownloadScheduler
  retryScheduler: RetryScheduler
  keyedMutex?: KeyedMutex
  now?: () => number
}

const buildDownloadTargetFromItem = (
  item: MediaFileDeliveryItem
): DownloadTarget =>
  new DownloadTarget({
    url: item.url,
    filename: item.filename,
    assetKey: item.assetKey,
    ...(item.mediaType !== undefined ? { mediaType: item.mediaType } : {}),
    ...(item.hlsUrl !== undefined ? { hlsUrl: item.hlsUrl } : {}),
    ...(item.mp4Bitrate !== undefined ? { mp4Bitrate: item.mp4Bitrate } : {}),
    ...(item.metadata !== undefined
      ? { metadata: MediaMetadata.create(item.metadata) }
      : {}),
  })

const effectiveFileSize = (item?: DownloadItem): number => {
  if (!item) return 0
  if (item.fileSize > 0) return item.fileSize
  if (item.fileSize === -1 && (item.bytesReceived ?? 0) > 0) {
    return item.bytesReceived ?? 0
  }
  return 0
}

const summarizeJobFailure = (
  job: DeliveryJob
): {
  lastErrorCategory?: DownloadErrorCategory
  lastErrorReason?: string
  lastDownloadId?: number
  allCanceledOnly: boolean
} => {
  const failedItems = job.items.filter(
    item => item.status === MediaFileDeliveryStatus.Failed
  )
  const canceledItems = job.items.filter(
    item => item.status === MediaFileDeliveryStatus.Canceled
  )
  const lastFailed = failedItems.at(-1)
  return {
    lastErrorCategory: lastFailed?.lastErrorCategory,
    lastErrorReason: lastFailed?.lastErrorReason,
    lastDownloadId: lastFailed?.downloadId,
    allCanceledOnly: failedItems.length === 0 && canceledItems.length > 0,
  }
}

export class DeliveryCoordinator {
  private readonly mutex: KeyedMutex
  private readonly now: () => number

  constructor(readonly deps: DeliveryCoordinatorDeps) {
    this.mutex = deps.keyedMutex ?? new KeyedMutex()
    this.now = deps.now ?? (() => Date.now())
  }

  private withJobLock<T>(jobId: string, fn: () => Promise<T>): Promise<T> {
    return this.mutex.runExclusive(jobId, fn)
  }

  async shouldBypassCacheForPost(
    platform: Platform,
    postId: string
  ): Promise<boolean> {
    if (platform !== Platform.X) return false
    const jobId = DeliveryJobId.fromPost(platform, postId).value
    const { value: existing } = await this.deps.deliveryJobRepo.getById(jobId)
    if (!existing) return false
    if (
      existing.status !== DeliveryJobStatus.PartialFailed &&
      existing.status !== DeliveryJobStatus.Failed
    ) {
      return false
    }
    return existing.items.some(
      item =>
        item.status === MediaFileDeliveryStatus.Failed &&
        item.lastErrorCategory === DownloadErrorCategory.UrlExpired
    )
  }

  async startOrResumeJob(
    params: StartDeliveryJobParams
  ): Promise<DeliveryJobStatus> {
    const jobId = DeliveryJobId.fromPost(params.platform, params.postId).value
    let itemsToEnqueue: { jobId: string; assetKey: string; url: string }[] = []
    let finalStatus: DeliveryJobStatus = DeliveryJobStatus.Queued
    let needsUrlRefresh = false

    const initialCheck = await this.withJobLock(jobId, async () => {
      const { value: existing } = await this.deps.deliveryJobRepo.getById(jobId)
      if (
        existing &&
        (existing.status === DeliveryJobStatus.Queued ||
          existing.status === DeliveryJobStatus.Downloading)
      ) {
        finalStatus = existing.status
        return 'in_progress' as const
      }

      if (existing && existing.status === DeliveryJobStatus.PartialFailed) {
        needsUrlRefresh =
          params.platform === Platform.X &&
          existing.items.some(
            item =>
              item.status === MediaFileDeliveryStatus.Failed &&
              item.lastErrorCategory === DownloadErrorCategory.UrlExpired
          )
        return 'resume_partial' as const
      }

      return 'create_new' as const
    })

    if (initialCheck === 'in_progress') {
      return finalStatus
    }

    let refreshedTargets: Map<string, MediaFileDeliveryTargetPatch> | undefined
    if (initialCheck === 'resume_partial') {
      if (needsUrlRefresh) {
        refreshedTargets = await this.refreshXPostTargets(
          params.postId,
          params.xTransactionIdProvider
        )
      }
      if (!refreshedTargets && params.items.length > 0) {
        refreshedTargets = new Map(
          params.items.map(item => [
            item.assetKey,
            {
              url: item.url,
              filename: item.filename,
              hlsUrl: item.hlsUrl,
              mp4Bitrate: item.mp4Bitrate,
              metadata: item.metadata,
            },
          ])
        )
      }
    }

    await this.withJobLock(jobId, async () => {
      const currentTime = new Date(this.now())
      if (initialCheck === 'resume_partial') {
        const { value: existing } =
          await this.deps.deliveryJobRepo.getById(jobId)
        if (existing && existing.status === DeliveryJobStatus.PartialFailed) {
          const retryItems = existing.prepareRetryFailedAssets(
            refreshedTargets,
            currentTime
          )
          await this.deps.deliveryJobRepo.save(existing)
          itemsToEnqueue = retryItems.map(item => ({
            jobId: existing.id.value,
            assetKey: item.assetKey,
            url: item.url,
          }))
          finalStatus = existing.status
          return
        }
      }

      const job = DeliveryJob.create({
        platform: params.platform,
        postId: params.postId,
        screenName: params.screenName,
        items: params.items,
        historyDraft: params.historyDraft,
        now: currentTime,
      })

      if (job.items.length === 0) {
        await this.saveHistoryQuietly(job.toDownloadHistory(currentTime))
        await this.deps.deliveryJobRepo.removeById(jobId)
        finalStatus = DeliveryJobStatus.Completed
        return
      }

      await this.deps.deliveryJobRepo.save(job)
      itemsToEnqueue = job.items.map(item => ({
        jobId: job.id.value,
        assetKey: item.assetKey,
        url: item.url,
      }))
      finalStatus = DeliveryJobStatus.Downloading
    })

    for (const item of itemsToEnqueue) {
      this.enqueueAsset(item.jobId, item.assetKey, item.url)
    }

    return finalStatus
  }

  async onDownloadDispatched(
    event: BrowserDownloadDispatchedEvent
  ): Promise<void> {
    const jobId = event.jobId
    const assetKey = event.assetKey
    if (!jobId || !assetKey) return

    await this.withJobLock(jobId, async () => {
      const { value: job } = await this.deps.deliveryJobRepo.getById(jobId)
      if (!job) return

      job.attachDownloadId(assetKey, event.downloadId, new Date(this.now()))
      this.deps.downloadScheduler.bindDownloadId(
        jobId,
        assetKey,
        event.downloadId
      )
      await this.deps.deliveryJobRepo.save(job)
    })
  }

  async onDownloadCompleted(event: DownloadEvent): Promise<boolean> {
    this.deps.downloadScheduler.releaseByDownloadId(event.downloadId)

    const ref = await this.resolveJobRefByDownloadId(event.downloadId)
    if (!ref) return false

    const downloadItem = await this.deps.downloadRepo.getById(event.downloadId)
    const size = effectiveFileSize(downloadItem)
    if (size <= 0) {
      await this.handleAssetFailure(
        ref.jobId,
        ref.assetKey,
        { interruptReason: DownloadInterruptReason.EmptyFile },
        event.downloadId
      )
      return true
    }

    let statusEvent: DeliveryJobStatusChanged | undefined

    await this.withJobLock(ref.jobId, async () => {
      const { value: job } = await this.deps.deliveryJobRepo.getById(ref.jobId)
      if (!job) return

      const asset = ref.assetKey
        ? job.getAsset(ref.assetKey)
        : job.findAssetByDownloadId(event.downloadId)
      if (!asset) return

      this.deps.downloadScheduler.releaseByAsset(ref.jobId, asset.assetKey)

      const currentTime = new Date(this.now())
      const accepted = job.markAssetCompleted(asset.assetKey, size, currentTime)
      if (!accepted) return

      if (job.status === DeliveryJobStatus.Completed) {
        await this.saveHistoryQuietly(job.toDownloadHistory(currentTime))
        await this.deps.deliveryJobRepo.removeById(ref.jobId)
        statusEvent = new DeliveryJobStatusChanged({
          jobId: job.id.value,
          platform: job.platform,
          postId: job.postId,
          screenName: job.screenName,
          status: DeliveryJobStatus.Completed,
          completedCount: job.completedCount,
          totalCount: job.totalCount,
          failedCount: job.failedCount,
        })
      } else if (job.status === DeliveryJobStatus.PartialFailed) {
        await this.deps.deliveryJobRepo.save(job)
        const summary = summarizeJobFailure(job)
        statusEvent = new DeliveryJobStatusChanged({
          jobId: job.id.value,
          platform: job.platform,
          postId: job.postId,
          screenName: job.screenName,
          status: DeliveryJobStatus.PartialFailed,
          completedCount: job.completedCount,
          totalCount: job.totalCount,
          failedCount: job.failedCount,
          lastErrorCategory: summary.lastErrorCategory,
          lastErrorReason: summary.lastErrorReason,
          lastDownloadId: summary.lastDownloadId,
          silent: summary.allCanceledOnly,
        })
      } else {
        await this.deps.deliveryJobRepo.save(job)
      }
    })

    if (statusEvent) {
      await this.deps.eventPublisher.publish(statusEvent)
    }

    return true
  }

  async onDownloadInterrupted(
    event: DownloadInterruptedEvent
  ): Promise<boolean> {
    this.deps.downloadScheduler.releaseByDownloadId(event.downloadId)

    const ref = await this.resolveJobRefByDownloadId(event.downloadId)
    if (!ref) return false

    await this.handleAssetFailure(
      ref.jobId,
      ref.assetKey,
      { interruptReason: event.reason },
      event.downloadId
    )
    return true
  }

  async onDispatchFailed(
    event: BrowserDownloadDispatchFailedEvent
  ): Promise<boolean> {
    if (!event.jobId || !event.assetKey) return false

    this.deps.downloadScheduler.releaseByAsset(event.jobId, event.assetKey)
    const errorMessage =
      typeof event.reason === 'string' ? event.reason : event.reason.message

    await this.handleAssetFailure(event.jobId, event.assetKey, {
      httpStatus: event.httpStatus,
      isNetworkError: event.isNetworkError,
      errorMessage,
    })
    return true
  }

  async handleOrphanedAsset(
    jobId: string,
    assetKey: string,
    downloadId?: number
  ): Promise<void> {
    if (downloadId !== undefined) {
      this.deps.downloadScheduler.releaseByDownloadId(downloadId)
    }
    this.deps.downloadScheduler.releaseByAsset(jobId, assetKey)

    await this.handleAssetFailure(
      jobId,
      assetKey,
      { interruptReason: DownloadInterruptReason.OrphanedDownload },
      downloadId
    )
    if (downloadId !== undefined) {
      await this.deps.downloadRecordRepo.removeById(downloadId)
    }
  }

  async requeueAsset(jobId: string, assetKey: string): Promise<void> {
    let targetUrl: string | undefined

    await this.withJobLock(jobId, async () => {
      const { value: job } = await this.deps.deliveryJobRepo.getById(jobId)
      if (!job) return
      const asset = job.getAsset(assetKey)
      if (!asset || asset.status === MediaFileDeliveryStatus.Completed) return

      asset.status = MediaFileDeliveryStatus.Queued
      asset.downloadId = undefined
      asset.nextRetryAt = undefined
      job.recomputeStatus()
      await this.deps.deliveryJobRepo.save(job)
      targetUrl = asset.url
    })

    if (targetUrl) {
      this.enqueueAsset(jobId, assetKey, targetUrl)
    }
  }

  async processDueRetries(currentNow: number = this.now()): Promise<void> {
    const { value: unsettled } = await this.deps.deliveryJobRepo.listUnsettled()
    if (!unsettled || unsettled.length === 0) return

    const toEnqueue: { jobId: string; assetKey: string; url: string }[] = []
    let earliestFutureRetryAt: number | undefined

    for (const candidate of unsettled) {
      await this.withJobLock(candidate.id.value, async () => {
        const { value: job } = await this.deps.deliveryJobRepo.getById(
          candidate.id.value
        )
        if (!job) return

        let changed = false
        for (const asset of job.items) {
          if (asset.status !== MediaFileDeliveryStatus.Retrying) continue
          const dueAt = asset.nextRetryAt ?? 0
          if (dueAt <= currentNow) {
            asset.status = MediaFileDeliveryStatus.Queued
            asset.downloadId = undefined
            asset.nextRetryAt = undefined
            toEnqueue.push({
              jobId: job.id.value,
              assetKey: asset.assetKey,
              url: asset.url,
            })
            changed = true
          } else if (
            earliestFutureRetryAt === undefined ||
            dueAt < earliestFutureRetryAt
          ) {
            earliestFutureRetryAt = dueAt
          }
        }

        if (changed) {
          job.recomputeStatus()
          await this.deps.deliveryJobRepo.save(job)
        }
      })
    }

    for (const item of toEnqueue) {
      this.enqueueAsset(item.jobId, item.assetKey, item.url)
    }

    if (earliestFutureRetryAt !== undefined) {
      await this.deps.retryScheduler.schedule(earliestFutureRetryAt)
    }
  }

  async retryJobFromNotification(downloadId: number): Promise<boolean> {
    const ref = await this.resolveJobRefByDownloadId(downloadId)
    if (!ref) return false

    const { value: initialJob } = await this.deps.deliveryJobRepo.getById(
      ref.jobId
    )
    if (!initialJob) return false

    const shouldRefresh =
      initialJob.platform === Platform.X &&
      initialJob.items.some(
        item =>
          item.status !== MediaFileDeliveryStatus.Completed &&
          item.lastErrorCategory === DownloadErrorCategory.UrlExpired
      )

    const refreshedTargets = shouldRefresh
      ? await this.refreshXPostTargets(initialJob.postId)
      : undefined

    let toEnqueue: { jobId: string; assetKey: string; url: string }[] = []
    let statusEvent: DeliveryJobStatusChanged | undefined

    await this.withJobLock(ref.jobId, async () => {
      const { value: job } = await this.deps.deliveryJobRepo.getById(ref.jobId)
      if (!job) return

      const retryItems = job.prepareRetryFailedAssets(
        refreshedTargets,
        new Date(this.now())
      )
      if (retryItems.length === 0) return

      await this.deps.deliveryJobRepo.save(job)
      toEnqueue = retryItems.map(item => ({
        jobId: job.id.value,
        assetKey: item.assetKey,
        url: item.url,
      }))
      statusEvent = new DeliveryJobStatusChanged({
        jobId: job.id.value,
        platform: job.platform,
        postId: job.postId,
        screenName: job.screenName,
        status: DeliveryJobStatus.Downloading,
        completedCount: job.completedCount,
        totalCount: job.totalCount,
        failedCount: job.failedCount,
        silent: true,
      })
    })

    await this.deps.downloadRecordRepo.removeById(downloadId)

    if (statusEvent) {
      await this.deps.eventPublisher.publish(statusEvent)
    }

    for (const item of toEnqueue) {
      this.enqueueAsset(item.jobId, item.assetKey, item.url)
    }

    return toEnqueue.length > 0
  }

  private async handleAssetFailure(
    jobId: string,
    assetKey: string | undefined,
    signal: DownloadFailureSignal,
    downloadId?: number
  ): Promise<void> {
    let nextRetryAt: number | undefined
    let shouldRefreshUrlFor:
      | {
          postId: string
          assetKey: string
          classified: ReturnType<typeof classifyDownloadError>
        }
      | undefined
    let statusEvent: DeliveryJobStatusChanged | undefined
    let shouldRemoveRecord = false

    await this.withJobLock(jobId, async () => {
      const { value: job } = await this.deps.deliveryJobRepo.getById(jobId)
      if (!job) return

      const asset = assetKey
        ? job.getAsset(assetKey)
        : downloadId !== undefined
          ? job.findAssetByDownloadId(downloadId)
          : undefined
      if (!asset || asset.status === MediaFileDeliveryStatus.Completed) return

      this.deps.downloadScheduler.releaseByAsset(jobId, asset.assetKey)

      const classified = classifyDownloadError(signal)
      const decision = decideRetryAction(
        classified,
        {
          transientRetryCount: asset.transientRetryCount,
          urlRefreshCount: asset.urlRefreshCount,
        },
        job.platform
      )
      const currentTime = new Date(this.now())

      switch (decision.action) {
        case RetryDecisionAction.CancelSilent: {
          job.markAssetCanceled(asset.assetKey, currentTime)
          shouldRemoveRecord = downloadId !== undefined

          if (job.isSettled) {
            const summary = summarizeJobFailure(job)
            if (
              job.status === DeliveryJobStatus.Failed &&
              summary.allCanceledOnly
            ) {
              await this.deps.deliveryJobRepo.removeById(jobId)
            } else {
              await this.deps.deliveryJobRepo.save(job)
            }
            statusEvent = new DeliveryJobStatusChanged({
              jobId: job.id.value,
              platform: job.platform,
              postId: job.postId,
              screenName: job.screenName,
              status: job.status,
              completedCount: job.completedCount,
              totalCount: job.totalCount,
              failedCount: job.failedCount,
              lastErrorCategory: summary.lastErrorCategory,
              lastErrorReason: summary.lastErrorReason,
              lastDownloadId: summary.lastDownloadId,
              silent: summary.allCanceledOnly,
            })
          } else {
            await this.deps.deliveryJobRepo.save(job)
          }
          break
        }

        case RetryDecisionAction.Backoff: {
          nextRetryAt = this.now() + decision.delayMs
          job.markAssetRetrying(
            asset.assetKey,
            {
              nextRetryAt,
              errorCategory: classified.category,
              errorReason: classified.reason,
              incrementTransientRetry: true,
            },
            currentTime
          )
          await this.deps.deliveryJobRepo.save(job)
          shouldRemoveRecord = downloadId !== undefined
          break
        }

        case RetryDecisionAction.RefreshUrl: {
          shouldRefreshUrlFor = {
            postId: job.postId,
            assetKey: asset.assetKey,
            classified,
          }
          break
        }

        case RetryDecisionAction.FailTerminal: {
          job.markAssetFailed(
            asset.assetKey,
            {
              errorCategory: classified.category,
              errorReason: classified.reason,
            },
            currentTime
          )
          await this.deps.deliveryJobRepo.save(job)
          if (job.isSettled) {
            const summary = summarizeJobFailure(job)
            statusEvent = new DeliveryJobStatusChanged({
              jobId: job.id.value,
              platform: job.platform,
              postId: job.postId,
              screenName: job.screenName,
              status: job.status,
              completedCount: job.completedCount,
              totalCount: job.totalCount,
              failedCount: job.failedCount,
              lastErrorCategory: classified.category,
              lastErrorReason: classified.reason,
              lastDownloadId: downloadId ?? summary.lastDownloadId,
              silent: false,
            })
          }
          break
        }
      }
    })

    if (shouldRemoveRecord && downloadId !== undefined) {
      await this.deps.downloadRecordRepo.removeById(downloadId)
    }

    if (nextRetryAt !== undefined) {
      await this.deps.retryScheduler.schedule(nextRetryAt)
    }

    if (shouldRefreshUrlFor) {
      const {
        postId,
        assetKey: targetAssetKey,
        classified,
      } = shouldRefreshUrlFor
      const refreshedTargets = await this.refreshXPostTargets(postId)
      const refreshed = refreshedTargets?.get(targetAssetKey)
      let enqueueRefreshedUrl: string | undefined

      await this.withJobLock(jobId, async () => {
        const { value: job } = await this.deps.deliveryJobRepo.getById(jobId)
        if (!job) return
        const asset = job.getAsset(targetAssetKey)
        if (!asset || asset.status === MediaFileDeliveryStatus.Completed) return

        const currentTime = new Date(this.now())
        if (refreshed) {
          job.updateAssetTarget(
            targetAssetKey,
            refreshed,
            { incrementUrlRefresh: true, requeue: true },
            currentTime
          )
          await this.deps.deliveryJobRepo.save(job)
          enqueueRefreshedUrl = refreshed.url
        } else {
          asset.urlRefreshCount += 1
          job.markAssetFailed(
            targetAssetKey,
            {
              errorCategory: classified.category,
              errorReason: classified.reason,
            },
            currentTime
          )
          await this.deps.deliveryJobRepo.save(job)
          if (job.isSettled) {
            const summary = summarizeJobFailure(job)
            statusEvent = new DeliveryJobStatusChanged({
              jobId: job.id.value,
              platform: job.platform,
              postId: job.postId,
              screenName: job.screenName,
              status: job.status,
              completedCount: job.completedCount,
              totalCount: job.totalCount,
              failedCount: job.failedCount,
              lastErrorCategory: classified.category,
              lastErrorReason: classified.reason,
              lastDownloadId: downloadId ?? summary.lastDownloadId,
              silent: false,
            })
          }
        }
      })

      if (enqueueRefreshedUrl) {
        if (downloadId !== undefined) {
          await this.deps.downloadRecordRepo.removeById(downloadId)
        }
        this.enqueueAsset(jobId, targetAssetKey, enqueueRefreshedUrl)
      }
    }

    if (statusEvent) {
      await this.deps.eventPublisher.publish(statusEvent)
    }
  }

  private enqueueAsset(jobId: string, assetKey: string, url: string): void {
    this.deps.downloadScheduler.enqueue({
      jobId,
      assetKey,
      url,
      execute: () => this.dispatchAsset(jobId, assetKey),
    })
  }

  private async dispatchAsset(
    jobId: string,
    assetKey: string
  ): Promise<{ dispatched: boolean; downloadId?: number }> {
    let snapshot:
      | {
          platform: Platform
          postId: string
          screenName: string
          item: MediaFileDeliveryItem
        }
      | undefined

    await this.withJobLock(jobId, async () => {
      const { value: job } = await this.deps.deliveryJobRepo.getById(jobId)
      if (!job) return
      const asset = job.getAsset(assetKey)
      if (
        !asset ||
        asset.status === MediaFileDeliveryStatus.Completed ||
        asset.status === MediaFileDeliveryStatus.Canceled
      ) {
        return
      }

      job.markAssetDownloading(assetKey, undefined, new Date(this.now()))
      await this.deps.deliveryJobRepo.save(job)
      snapshot = {
        platform: job.platform,
        postId: job.postId,
        screenName: job.screenName,
        item: { ...asset },
      }
    })

    if (!snapshot) return { dispatched: false }

    const { askWhereToSave } = await this.deps.downloadSettingsRepo.get()
    const { embedMetadata } = await this.deps.featureSettingsRepo.get()

    const downloader = this.deps.downloaderBuilder({
      targetTweet: new TweetInfo({
        tweetId: snapshot.postId,
        screenName: snapshot.screenName,
      }),
      shouldPrompt: askWhereToSave,
      platform: snapshot.platform,
      embedMetadata,
    })

    const target = buildDownloadTargetFromItem(snapshot.item)
    await downloader.process({ target, jobId, assetKey })

    const dispatchedEvent = downloader.events.find(
      (event): event is BrowserDownloadDispatched =>
        event instanceof BrowserDownloadDispatched ||
        event.name === 'download:status:dispatched:browser'
    )

    if (dispatchedEvent) {
      this.deps.downloadScheduler.bindDownloadId(
        jobId,
        assetKey,
        dispatchedEvent.downloadId
      )
    }

    await this.deps.eventPublisher.publishAll(...downloader.events)

    return dispatchedEvent
      ? { dispatched: true, downloadId: dispatchedEvent.downloadId }
      : { dispatched: false }
  }

  private async refreshXPostTargets(
    postId: string,
    xTransactionIdProvider?: TransactionIdProvider
  ): Promise<Map<string, MediaFileDeliveryTargetPatch> | undefined> {
    await this.deps.tweetCacheRepo.remove(postId)
    await this.deps.invalidateNativeTweetCache?.(postId)

    const solution = this.deps.solutionProvider()
    const tweetResult = isTransactionIdConsumer(solution)
      ? await solution.process({
          tweetId: postId,
          bypassCache: true,
          transactionIdProvider: xTransactionIdProvider,
        })
      : await solution.process({
          tweetId: postId,
          bypassCache: true,
        })

    await this.deps.eventPublisher.publishAll(...solution.events)

    if (isErrorResult(tweetResult)) return undefined

    const freshTweet = tweetResult.value
    await this.deps.tweetCacheRepo.save(freshTweet)

    const filenameSetting = await this.deps.filenameSettingRepo.get()
    const { includeVideoThumbnail } = await this.deps.featureSettingsRepo.get()
    const shouldInclude = (mediaFile: TweetMediaFile) =>
      includeVideoThumbnail || !mediaFile.isThumbnail

    const targetMap = new Map<string, MediaFileDeliveryTargetPatch>()
    for (const mediaFile of tweetToAvailableTweetMediaFiles(freshTweet).filter(
      shouldInclude
    )) {
      const assetKey = makeDeliveryAssetKey(
        mediaFile.mapBy(p => p.type),
        mediaFile.serial
      )
      const hlsUrl = mediaFile.mapBy(p => p.hlsUrl)
      const mp4Bitrate = mediaFile.mapBy(p => p.mp4Bitrate)
      const metadata = mediaFile.mapBy(p => p.metadata)
      targetMap.set(assetKey, {
        url: mediaFile.mapBy(p => p.source),
        filename: filenameSetting.makeFilename(mediaFile),
        ...(hlsUrl ? { hlsUrl } : {}),
        ...(mp4Bitrate !== undefined ? { mp4Bitrate } : {}),
        ...(metadata ? { metadata: metadata.mapBy(p => p) } : {}),
      })
    }

    return targetMap
  }

  private async resolveJobRefByDownloadId(
    downloadId: number
  ): Promise<{ jobId: string; assetKey?: string } | undefined> {
    const { value: record } =
      await this.deps.downloadRecordRepo.getById(downloadId)
    const recordJobId = record?.mapBy(props => props.jobId)
    const recordAssetKey = record?.mapBy(props => props.assetKey)
    if (recordJobId) {
      return { jobId: recordJobId, assetKey: recordAssetKey }
    }

    const { value: job } =
      await this.deps.deliveryJobRepo.getByDownloadId(downloadId)
    if (!job) return undefined
    const asset = job.findAssetByDownloadId(downloadId)
    return { jobId: job.id.value, assetKey: asset?.assetKey }
  }

  private async saveHistoryQuietly(
    history: ReturnType<DeliveryJob['toDownloadHistory']>
  ): Promise<void> {
    const error = await this.deps.downloadHistoryRepo.save(history)
    if (error) {
      // eslint-disable-next-line no-console
      console.error(error)
    }
  }
}
