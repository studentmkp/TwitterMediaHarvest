/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import {
  DeliveryJob,
  DeliveryJobId,
  type MediaFileDeliveryItem,
} from '#domain/entities/deliveryJob'
import type { IDeliveryJobRepository } from '#domain/repositories/deliveryJob'
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import type { DownloadIDB } from '#libs/idb/download/db'
import type {
  DeliveryJobAssetItem,
  DeliveryJobRecordItem,
  DownloadDBSchema,
} from '#libs/idb/download/schema'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { toError } from 'fp-ts/lib/Either'
import type { IDBPDatabase } from 'idb'

export class IDBDeliveryJobRepository implements IDeliveryJobRepository {
  constructor(readonly idb: DownloadIDB) {}

  async getById(jobId: string): AsyncResult<DeliveryJob | undefined> {
    const { value: client, error: clientError } = await this.connect()
    if (clientError) return toErrorResult(clientError)

    try {
      const item = await client.get('deliveryJob', IDBKeyRange.only(jobId))
      return toSuccessResult(item ? recordToDeliveryJob(item) : undefined)
    } catch (error) {
      return toErrorResult(toError(error))
    }
  }

  async getByDownloadId(
    downloadId: number
  ): AsyncResult<DeliveryJob | undefined> {
    const { value: client, error: clientError } = await this.connect()
    if (clientError) return toErrorResult(clientError)

    try {
      const items = await client.getAll('deliveryJob')
      const matched = items.find(record =>
        record.items.some(asset => asset.downloadId === downloadId)
      )
      return toSuccessResult(matched ? recordToDeliveryJob(matched) : undefined)
    } catch (error) {
      return toErrorResult(toError(error))
    }
  }

  async listUnsettled(): AsyncResult<DeliveryJob[]> {
    const { value: client, error: clientError } = await this.connect()
    if (clientError) return toErrorResult(clientError)

    try {
      const items = await client.getAll('deliveryJob')
      const unsettled = items
        .filter(item => item.status !== DeliveryJobStatus.Completed)
        .map(recordToDeliveryJob)
      return toSuccessResult(unsettled)
    } catch (error) {
      return toErrorResult(toError(error))
    }
  }

  async save(job: DeliveryJob): Promise<UnsafeTask> {
    const { value: client, error: clientError } = await this.connect()
    if (clientError) return clientError

    try {
      await client.put('deliveryJob', deliveryJobToRecord(job))
      return undefined
    } catch (error) {
      return toError(error)
    }
  }

  async removeById(jobId: string): Promise<UnsafeTask> {
    const { value: client, error: clientError } = await this.connect()
    if (clientError) return clientError

    try {
      await client.delete('deliveryJob', IDBKeyRange.only(jobId))
      return undefined
    } catch (error) {
      return toError(error)
    }
  }

  private async connect(): AsyncResult<IDBPDatabase<DownloadDBSchema>> {
    try {
      const client = await this.idb.connect()
      return toSuccessResult(client)
    } catch (error) {
      return toErrorResult(toError(error))
    }
  }
}

const assetItemToDomain = (
  item: DeliveryJobAssetItem
): MediaFileDeliveryItem => ({
  assetKey: item.assetKey,
  url: item.url,
  filename: item.filename,
  ...(item.mediaType !== undefined ? { mediaType: item.mediaType } : {}),
  ...(item.hlsUrl !== undefined ? { hlsUrl: item.hlsUrl } : {}),
  ...(item.mp4Bitrate !== undefined ? { mp4Bitrate: item.mp4Bitrate } : {}),
  ...(item.metadata !== undefined
    ? {
        metadata: {
          ...item.metadata,
          hashtags: [...item.metadata.hashtags],
          createdAt: new Date(item.metadata.createdAt),
        },
      }
    : {}),
  status: item.status,
  ...(item.downloadId !== undefined ? { downloadId: item.downloadId } : {}),
  ...(item.fileSize !== undefined ? { fileSize: item.fileSize } : {}),
  transientRetryCount: item.transientRetryCount,
  urlRefreshCount: item.urlRefreshCount,
  ...(item.nextRetryAt !== undefined ? { nextRetryAt: item.nextRetryAt } : {}),
  ...(item.lastErrorCategory !== undefined
    ? { lastErrorCategory: item.lastErrorCategory }
    : {}),
  ...(item.lastErrorReason !== undefined
    ? { lastErrorReason: item.lastErrorReason }
    : {}),
})

const assetDomainToItem = (
  item: MediaFileDeliveryItem
): DeliveryJobAssetItem => ({
  assetKey: item.assetKey,
  url: item.url,
  filename: item.filename,
  ...(item.mediaType !== undefined ? { mediaType: item.mediaType } : {}),
  ...(item.hlsUrl !== undefined ? { hlsUrl: item.hlsUrl } : {}),
  ...(item.mp4Bitrate !== undefined ? { mp4Bitrate: item.mp4Bitrate } : {}),
  ...(item.metadata !== undefined
    ? {
        metadata: {
          ...item.metadata,
          hashtags: [...item.metadata.hashtags],
          createdAt: item.metadata.createdAt.getTime(),
        },
      }
    : {}),
  status: item.status,
  ...(item.downloadId !== undefined ? { downloadId: item.downloadId } : {}),
  ...(item.fileSize !== undefined ? { fileSize: item.fileSize } : {}),
  transientRetryCount: item.transientRetryCount,
  urlRefreshCount: item.urlRefreshCount,
  ...(item.nextRetryAt !== undefined ? { nextRetryAt: item.nextRetryAt } : {}),
  ...(item.lastErrorCategory !== undefined
    ? { lastErrorCategory: item.lastErrorCategory }
    : {}),
  ...(item.lastErrorReason !== undefined
    ? { lastErrorReason: item.lastErrorReason }
    : {}),
})

const recordToDeliveryJob = (record: DeliveryJobRecordItem): DeliveryJob =>
  new DeliveryJob(new DeliveryJobId(record.id), {
    platform: record.platform,
    postId: record.postId,
    screenName: record.screenName,
    status: record.status,
    items: record.items.map(assetItemToDomain),
    historyDraft: {
      platform: record.historyDraft.platform,
      postId: record.historyDraft.postId,
      tweetUser: { ...record.historyDraft.tweetUser },
      mediaType: record.historyDraft.mediaType,
      hashtags: [...record.historyDraft.hashtags],
      ...(record.historyDraft.thumbnail !== undefined
        ? { thumbnail: record.historyDraft.thumbnail }
        : {}),
      tweetTime: new Date(record.historyDraft.tweetTime),
    },
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  })

const deliveryJobToRecord = (job: DeliveryJob): DeliveryJobRecordItem =>
  job.mapBy((id, props) => ({
    id: id.value,
    platform: props.platform,
    postId: props.postId,
    screenName: props.screenName,
    status: props.status,
    items: props.items.map(assetDomainToItem),
    historyDraft: {
      platform: props.historyDraft.platform,
      postId: props.historyDraft.postId,
      tweetUser: { ...props.historyDraft.tweetUser },
      mediaType: props.historyDraft.mediaType,
      hashtags: [...props.historyDraft.hashtags],
      ...(props.historyDraft.thumbnail !== undefined
        ? { thumbnail: props.historyDraft.thumbnail }
        : {}),
      tweetTime: props.historyDraft.tweetTime.getTime(),
    },
    createdAt: props.createdAt.getTime(),
    updatedAt: props.updatedAt.getTime(),
  }))
