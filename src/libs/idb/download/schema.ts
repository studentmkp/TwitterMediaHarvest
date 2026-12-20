/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type ConflictAction from '#enums/ConflictAction'
import type {
  DeliveryJobStatus,
  MediaFileDeliveryStatus,
} from '#enums/deliveryStatus'
import type { DownloadErrorCategory } from '#enums/downloadErrorCategory'
import type MediaType from '#enums/mediaType'
import type Platform from '#enums/platform'
import type { DBSchema } from 'idb'

export type DownloadDBVersion = 1 | 2 | 3 | 4 | 5

export interface DownloadDBSchema extends DBSchema {
  record: {
    key: number
    value: DownloadRecordItem
  }
  history: {
    key: string
    value: DownloadHistoryItem
    indexes: {
      byUserName: string[]
      byTweetTime: Date
      byDownloadTime: Date
      byPlatform: Platform
    }
  }
  hashtag: {
    key: string
    value: HashtagItem
  }
  deliveryJob: {
    key: string
    value: DeliveryJobRecordItem
    indexes: {
      byStatus: DeliveryJobStatus
      byPlatform: Platform
    }
  }
}

export type DownloadHistoryItem = {
  /**
   * Download history key.
   * X keeps the bare tweet id; other platforms are prefixed (e.g. `threads:<shortcode>`).
   * @see DownloadHistoryId.fromPost
   */
  tweetId: string
  platform: Platform
  userId: string
  displayName: string
  screenName: string
  tweetTime: Date
  downloadTime: Date
  mediaType: MediaType
  thumbnail?: string
  hashtags: Set<string>
}

export type HashtagItem = {
  name: string
  tweetIds: Set<string>
}

export type DownloadRecordItem = {
  id: number
  /** Missing on records saved before Threads support: those are X downloads. */
  platform?: Platform
  tweetInfo: {
    screenName: string
    tweetId: string
  }
  filename: string
  url: string
  saveAs: boolean
  conflictAction: ConflictAction
  recordedAt: number
  jobId?: string
  assetKey?: string
}

export type DeliveryJobMetadataItem = {
  creator: string
  sourceUrl: string
  description: string
  altText?: string
  hashtags: string[]
  createdAt: number
}

export type DeliveryJobAssetItem = {
  assetKey: string
  url: string
  filename: string
  mediaType?: 'image' | 'thumbnail' | 'video'
  hlsUrl?: string
  mp4Bitrate?: number
  metadata?: DeliveryJobMetadataItem
  status: MediaFileDeliveryStatus
  downloadId?: number
  fileSize?: number
  transientRetryCount: number
  urlRefreshCount: number
  nextRetryAt?: number
  lastErrorCategory?: DownloadErrorCategory
  lastErrorReason?: string
}

export type DeliveryJobHistoryDraftItem = {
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
  tweetTime: number
}

export type DeliveryJobRecordItem = {
  id: string
  platform: Platform
  postId: string
  screenName: string
  status: DeliveryJobStatus
  items: DeliveryJobAssetItem[]
  historyDraft: DeliveryJobHistoryDraftItem
  createdAt: number
  updatedAt: number
}
