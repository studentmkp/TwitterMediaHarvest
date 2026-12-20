/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import {
  DownloadHistory,
  DownloadHistoryId,
} from '#domain/entities/downloadHistory'
import { DownloadHistoryTweetUser } from '#domain/valueObjects/downloadHistoryTweetUser'
import type { MediaMetadataProps } from '#domain/valueObjects/mediaMetadata'
import {
  DeliveryJobStatus,
  MediaFileDeliveryStatus,
} from '#enums/deliveryStatus'
import type { DownloadErrorCategory } from '#enums/downloadErrorCategory'
import type MediaType from '#enums/mediaType'
import Platform from '#enums/platform'
import { Entity, EntityId } from './base'

export class DeliveryJobId extends EntityId<string> {
  /**
   * Aligns with `DownloadHistoryId.fromPost(platform, postId)`:
   * X keeps the bare tweet id; other platforms are prefixed (e.g. `threads:<shortcode>`).
   */
  static fromPost(platform: Platform, postId: string): DeliveryJobId {
    return new DeliveryJobId(
      platform === Platform.X ? postId : `${platform}:${postId}`
    )
  }
}

export type DeliveryHistoryDraft = {
  platform: Platform
  postId: string
  tweetUser: {
    userId: string
    displayName: string
    screenName: string
  }
  mediaType: MediaType
  hashtags: string[]
  thumbnail?: string
  tweetTime: Date
}

export type MediaFileDeliveryTargetPatch = {
  url: string
  filename?: string
  hlsUrl?: string
  mp4Bitrate?: number
  metadata?: MediaMetadataProps
}

export type MediaFileDeliveryItemInit = {
  assetKey: string
  url: string
  filename: string
  mediaType?: 'image' | 'thumbnail' | 'video'
  hlsUrl?: string
  mp4Bitrate?: number
  metadata?: MediaMetadataProps
}

export type MediaFileDeliveryItem = MediaFileDeliveryItemInit & {
  status: MediaFileDeliveryStatus
  downloadId?: number
  fileSize?: number
  transientRetryCount: number
  urlRefreshCount: number
  nextRetryAt?: number
  lastErrorCategory?: DownloadErrorCategory
  lastErrorReason?: string
}

export type DeliveryJobProps = {
  platform: Platform
  postId: string
  screenName: string
  status: DeliveryJobStatus
  items: MediaFileDeliveryItem[]
  historyDraft: DeliveryHistoryDraft
  createdAt: Date
  updatedAt: Date
}

export type AssetRetryPatch = {
  nextRetryAt: number
  errorCategory: DownloadErrorCategory
  errorReason: string
  incrementTransientRetry?: boolean
  incrementUrlRefresh?: boolean
}

export type AssetErrorPatch = {
  errorCategory: DownloadErrorCategory
  errorReason: string
}

export const isDeliveryJobSettled = (status: DeliveryJobStatus): boolean =>
  status === DeliveryJobStatus.Completed ||
  status === DeliveryJobStatus.PartialFailed ||
  status === DeliveryJobStatus.Failed

export const isMediaFileDeliveryActive = (
  status: MediaFileDeliveryStatus
): boolean =>
  status === MediaFileDeliveryStatus.Queued ||
  status === MediaFileDeliveryStatus.Downloading ||
  status === MediaFileDeliveryStatus.Retrying

export class DeliveryJob extends Entity<DeliveryJobId, DeliveryJobProps> {
  static create(params: {
    platform: Platform
    postId: string
    screenName: string
    items: MediaFileDeliveryItemInit[]
    historyDraft: DeliveryHistoryDraft
    now?: Date
  }): DeliveryJob {
    const now = params.now ?? new Date()
    const items: MediaFileDeliveryItem[] = params.items.map(item => ({
      ...item,
      status: MediaFileDeliveryStatus.Queued,
      transientRetryCount: 0,
      urlRefreshCount: 0,
    }))

    const job = new DeliveryJob(
      DeliveryJobId.fromPost(params.platform, params.postId),
      {
        platform: params.platform,
        postId: params.postId,
        screenName: params.screenName,
        status: DeliveryJobStatus.Queued,
        items,
        historyDraft: params.historyDraft,
        createdAt: now,
        updatedAt: now,
      }
    )
    job.recomputeStatus()
    return job
  }

  get platform(): Platform {
    return this.props.platform
  }

  get postId(): string {
    return this.props.postId
  }

  get screenName(): string {
    return this.props.screenName
  }

  get status(): DeliveryJobStatus {
    return this.props.status
  }

  get items(): readonly MediaFileDeliveryItem[] {
    return this.props.items
  }

  get historyDraft(): DeliveryHistoryDraft {
    return this.props.historyDraft
  }

  get createdAt(): Date {
    return this.props.createdAt
  }

  get updatedAt(): Date {
    return this.props.updatedAt
  }

  get totalCount(): number {
    return this.props.items.length
  }

  get completedCount(): number {
    return this.props.items.filter(
      item => item.status === MediaFileDeliveryStatus.Completed
    ).length
  }

  get failedCount(): number {
    return this.props.items.filter(
      item => item.status === MediaFileDeliveryStatus.Failed
    ).length
  }

  get isSettled(): boolean {
    return isDeliveryJobSettled(this.props.status)
  }

  getAsset(assetKey: string): MediaFileDeliveryItem | undefined {
    return this.props.items.find(item => item.assetKey === assetKey)
  }

  findAssetByDownloadId(downloadId: number): MediaFileDeliveryItem | undefined {
    return this.props.items.find(item => item.downloadId === downloadId)
  }

  markAssetDownloading(
    assetKey: string,
    downloadId?: number,
    now: Date = new Date()
  ): MediaFileDeliveryItem | undefined {
    const asset = this.getAsset(assetKey)
    if (!asset) return undefined

    asset.status = MediaFileDeliveryStatus.Downloading
    if (downloadId !== undefined) asset.downloadId = downloadId
    asset.nextRetryAt = undefined
    this.props.updatedAt = now
    this.recomputeStatus()
    return asset
  }

  attachDownloadId(
    assetKey: string,
    downloadId: number,
    now: Date = new Date()
  ): MediaFileDeliveryItem | undefined {
    const asset = this.getAsset(assetKey)
    if (!asset) return undefined

    asset.downloadId = downloadId
    if (
      asset.status === MediaFileDeliveryStatus.Queued ||
      asset.status === MediaFileDeliveryStatus.Retrying
    ) {
      asset.status = MediaFileDeliveryStatus.Downloading
    }
    asset.nextRetryAt = undefined
    this.props.updatedAt = now
    this.recomputeStatus()
    return asset
  }

  /**
   * Marks an asset as Completed only when `fileSize > 0`.
   * Returns `false` if `fileSize <= 0` or the asset does not exist.
   */
  markAssetCompleted(
    assetKey: string,
    fileSize: number,
    now: Date = new Date()
  ): boolean {
    if (!(fileSize > 0)) return false
    const asset = this.getAsset(assetKey)
    if (!asset) return false

    asset.status = MediaFileDeliveryStatus.Completed
    asset.fileSize = fileSize
    asset.nextRetryAt = undefined
    asset.lastErrorCategory = undefined
    asset.lastErrorReason = undefined
    this.props.updatedAt = now
    this.recomputeStatus()
    return true
  }

  markAssetRetrying(
    assetKey: string,
    patch: AssetRetryPatch,
    now: Date = new Date()
  ): MediaFileDeliveryItem | undefined {
    const asset = this.getAsset(assetKey)
    if (!asset) return undefined

    asset.status = MediaFileDeliveryStatus.Retrying
    asset.downloadId = undefined
    asset.nextRetryAt = patch.nextRetryAt
    asset.lastErrorCategory = patch.errorCategory
    asset.lastErrorReason = patch.errorReason
    if (patch.incrementTransientRetry) asset.transientRetryCount += 1
    if (patch.incrementUrlRefresh) asset.urlRefreshCount += 1
    this.props.updatedAt = now
    this.recomputeStatus()
    return asset
  }

  updateAssetTarget(
    assetKey: string,
    refreshed: MediaFileDeliveryTargetPatch,
    options: { incrementUrlRefresh?: boolean; requeue?: boolean } = {},
    now: Date = new Date()
  ): MediaFileDeliveryItem | undefined {
    const asset = this.getAsset(assetKey)
    if (!asset) return undefined

    asset.url = refreshed.url
    if (refreshed.filename !== undefined) asset.filename = refreshed.filename
    if (refreshed.hlsUrl !== undefined) asset.hlsUrl = refreshed.hlsUrl
    if (refreshed.mp4Bitrate !== undefined)
      asset.mp4Bitrate = refreshed.mp4Bitrate
    if (refreshed.metadata !== undefined) asset.metadata = refreshed.metadata
    if (options.incrementUrlRefresh) asset.urlRefreshCount += 1
    if (options.requeue) {
      asset.status = MediaFileDeliveryStatus.Queued
      asset.downloadId = undefined
      asset.nextRetryAt = undefined
    }
    this.props.updatedAt = now
    this.recomputeStatus()
    return asset
  }

  markAssetFailed(
    assetKey: string,
    patch: AssetErrorPatch,
    now: Date = new Date()
  ): MediaFileDeliveryItem | undefined {
    const asset = this.getAsset(assetKey)
    if (!asset) return undefined

    asset.status = MediaFileDeliveryStatus.Failed
    asset.nextRetryAt = undefined
    asset.lastErrorCategory = patch.errorCategory
    asset.lastErrorReason = patch.errorReason
    this.props.updatedAt = now
    this.recomputeStatus()
    return asset
  }

  markAssetCanceled(
    assetKey: string,
    now: Date = new Date()
  ): MediaFileDeliveryItem | undefined {
    const asset = this.getAsset(assetKey)
    if (!asset) return undefined

    asset.status = MediaFileDeliveryStatus.Canceled
    asset.nextRetryAt = undefined
    this.props.updatedAt = now
    this.recomputeStatus()
    return asset
  }

  /**
   * Resets only non-Completed items for retry and optionally applies refreshed URLs.
   * Already completed Media Files are preserved untouched.
   */
  prepareRetryFailedAssets(
    refreshedTargets?: ReadonlyMap<string, MediaFileDeliveryTargetPatch>,
    now: Date = new Date()
  ): MediaFileDeliveryItem[] {
    const retryItems: MediaFileDeliveryItem[] = []

    for (const asset of this.props.items) {
      if (asset.status === MediaFileDeliveryStatus.Completed) continue

      const refreshed = refreshedTargets?.get(asset.assetKey)
      if (refreshed) {
        asset.url = refreshed.url
        if (refreshed.filename !== undefined)
          asset.filename = refreshed.filename
        if (refreshed.hlsUrl !== undefined) asset.hlsUrl = refreshed.hlsUrl
        if (refreshed.mp4Bitrate !== undefined)
          asset.mp4Bitrate = refreshed.mp4Bitrate
        if (refreshed.metadata !== undefined)
          asset.metadata = refreshed.metadata
      }

      asset.status = MediaFileDeliveryStatus.Queued
      asset.downloadId = undefined
      asset.nextRetryAt = undefined
      asset.transientRetryCount = 0
      asset.urlRefreshCount = 0
      asset.lastErrorCategory = undefined
      asset.lastErrorReason = undefined
      retryItems.push(asset)
    }

    this.props.updatedAt = now
    this.recomputeStatus()
    if (retryItems.length > 0) {
      this.props.status = DeliveryJobStatus.Downloading
    }
    return retryItems
  }

  recomputeStatus(): DeliveryJobStatus {
    const { items } = this.props
    if (items.length === 0) {
      this.props.status = DeliveryJobStatus.Completed
      return this.props.status
    }

    const allQueued = items.every(
      item => item.status === MediaFileDeliveryStatus.Queued
    )
    if (allQueued) {
      this.props.status = DeliveryJobStatus.Queued
      return this.props.status
    }

    const hasActive = items.some(item => isMediaFileDeliveryActive(item.status))
    if (hasActive) {
      this.props.status = DeliveryJobStatus.Downloading
      return this.props.status
    }

    const completedCount = this.completedCount
    if (completedCount === items.length) {
      this.props.status = DeliveryJobStatus.Completed
    } else if (completedCount > 0) {
      this.props.status = DeliveryJobStatus.PartialFailed
    } else {
      this.props.status = DeliveryJobStatus.Failed
    }

    return this.props.status
  }

  toDownloadHistory(downloadTime: Date = new Date()): DownloadHistory {
    const draft = this.props.historyDraft
    return new DownloadHistory(
      DownloadHistoryId.fromPost(draft.platform, draft.postId),
      {
        platform: draft.platform,
        tweetUser: new DownloadHistoryTweetUser({ ...draft.tweetUser }),
        mediaType: draft.mediaType,
        hashtags: [...draft.hashtags],
        thumbnail: draft.thumbnail,
        tweetTime: draft.tweetTime,
        downloadTime,
      }
    )
  }
}

export const makeDeliveryAssetKey = (
  mediaType: 'image' | 'thumbnail' | 'video',
  serial: number
): string => `${mediaType}:${serial}`

export const downloadHistoryToDraft = (
  history: DownloadHistory
): DeliveryHistoryDraft =>
  history.mapBy((_, props) => ({
    platform: props.platform,
    postId: history.postId,
    tweetUser: props.tweetUser.mapBy(user => ({ ...user })),
    mediaType: props.mediaType,
    hashtags: [...props.hashtags],
    ...(props.thumbnail !== undefined ? { thumbnail: props.thumbnail } : {}),
    tweetTime: props.tweetTime,
  }))
