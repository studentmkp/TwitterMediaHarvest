/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import BrowserDownloadDispatchFailed from '#domain/events/BrowserDownloadDispatchFailed'
import BrowserDownloadDispatched from '#domain/events/BrowserDownloadDispatched'
import type {
  DownloadMediaFileCommand,
  DownloadMediaFileUseCase,
} from '#domain/useCases/downloadMediaFile'
import { DownloadConfig } from '#domain/valueObjects/downloadConfig'
import { DownloadTarget } from '#domain/valueObjects/downloadTarget'
import type { TweetInfo } from '#domain/valueObjects/tweetInfo'
import ConflictAction from '#enums/ConflictAction'
import type Platform from '#enums/platform'
import type { IBlobUrlDelivery } from '#infra/media/blobUrlDelivery'
import { isMediaFetchError } from '#infra/media/mediaFetchError'
import type {
  IMediaPipeline,
  MediaPipelineRequest,
} from '#infra/media/mediaPipeline'
import { downloadConfigToBrowserDownloadOptions } from '#mappers/downloadConfig'
import { isErrorResult } from '#utils/result'
import { downloads, runtime } from 'webextension-polyfill'

export type BrowserDownloadMediaFileOptions = {
  embedMetadata?: boolean
  mediaPipeline?: IMediaPipeline
  blobUrlDelivery?: IBlobUrlDelivery
}

export class BrowserDownloadMediaFile implements DownloadMediaFileUseCase {
  #ok: boolean
  #events: IDomainEvent[]

  readonly askWhereToSave: boolean
  readonly targetTweet: TweetInfo
  readonly platform: Platform
  private readonly embedMetadata: boolean
  private readonly mediaPipeline?: IMediaPipeline
  private readonly blobUrlDelivery?: IBlobUrlDelivery

  constructor(
    targetTweet: TweetInfo,
    askWhereToSave: boolean,
    platform: Platform,
    options: BrowserDownloadMediaFileOptions = {}
  ) {
    this.targetTweet = targetTweet
    this.askWhereToSave = askWhereToSave
    this.platform = platform
    this.embedMetadata = options.embedMetadata ?? true
    this.mediaPipeline = options.mediaPipeline
    this.blobUrlDelivery = options.blobUrlDelivery
    this.#events = []
    this.#ok = true
  }

  get isOk() {
    return this.#ok
  }

  get events() {
    return this.#events
  }

  private downloadTargetToConfig(target: DownloadTarget): DownloadConfig {
    return new DownloadConfig({
      conflictAction: ConflictAction.Overwrite,
      saveAs: this.askWhereToSave,
      url: target.mapBy(props => props.url),
      filename: target.mapBy(props => props.filename),
    })
  }

  private buildPipelineRequest(
    target: DownloadTarget | DownloadConfig
  ): MediaPipelineRequest {
    if (target instanceof DownloadTarget) {
      return target.mapBy(props => ({
        url: props.url,
        mediaType: props.mediaType,
        hlsUrl: props.hlsUrl,
        mp4Bitrate: props.mp4Bitrate,
        metadata: props.metadata,
        embedMetadata: this.embedMetadata,
      }))
    }

    return target.mapBy(props => ({
      url: props.url,
      embedMetadata: false,
    }))
  }

  /**
   * @fires BrowserDownloadDispatched - When the download operation is dispatched successfully.
   * @fires BrowserDownloadDispatchFailed - When the browser refuses to start the download or media validation fails.
   */
  async process(command: DownloadMediaFileCommand): Promise<void> {
    const config =
      command.target instanceof DownloadTarget
        ? this.downloadTargetToConfig(command.target)
        : command.target
    const jobId = command.jobId
    const assetKey =
      command.assetKey ??
      (command.target instanceof DownloadTarget
        ? command.target.mapBy(props => props.assetKey)
        : undefined)

    const baseOptions = downloadConfigToBrowserDownloadOptions(config)
    let deliveryBlobUrl: string | undefined

    if (this.mediaPipeline && this.blobUrlDelivery) {
      const processed = await this.mediaPipeline.process(
        this.buildPipelineRequest(command.target)
      )

      if (isErrorResult(processed)) {
        const error = processed.error
        this.#events.push(
          new BrowserDownloadDispatchFailed({
            reason: error,
            tweetInfo: this.targetTweet,
            jobId,
            assetKey,
            platform: this.platform,
            ...(isMediaFetchError(error)
              ? {
                  httpStatus: error.httpStatus,
                  isNetworkError: error.isNetworkError,
                }
              : {}),
          })
        )
        this.#ok = false
        return
      }

      try {
        deliveryBlobUrl = await this.blobUrlDelivery.createBlobUrl(
          processed.value.bytes,
          processed.value.mimeType
        )
      } catch (error) {
        this.#events.push(
          new BrowserDownloadDispatchFailed({
            reason: error instanceof Error ? error : String(error),
            tweetInfo: this.targetTweet,
            jobId,
            assetKey,
            platform: this.platform,
          })
        )
        this.#ok = false
        return
      }
    }

    let downloadId: number | undefined
    try {
      downloadId = await downloads.download(
        deliveryBlobUrl ? { ...baseOptions, url: deliveryBlobUrl } : baseOptions
      )
    } catch (error) {
      if (deliveryBlobUrl && this.blobUrlDelivery) {
        await this.blobUrlDelivery.revokeUrl(deliveryBlobUrl)
      }
      this.#events.push(
        new BrowserDownloadDispatchFailed({
          reason: error instanceof Error ? error : String(error),
          tweetInfo: this.targetTweet,
          jobId,
          assetKey,
          platform: this.platform,
        })
      )
      this.#ok = false
      return
    }

    if (isDownloadFailed(downloadId)) {
      if (deliveryBlobUrl && this.blobUrlDelivery) {
        await this.blobUrlDelivery.revokeUrl(deliveryBlobUrl)
      }
      this.#events.push(
        new BrowserDownloadDispatchFailed({
          reason: (runtime.lastError as Error) ?? 'Failed to download',
          tweetInfo: this.targetTweet,
          jobId,
          assetKey,
          platform: this.platform,
        })
      )
      this.#ok = false
      return
    }

    if (deliveryBlobUrl && this.blobUrlDelivery) {
      this.blobUrlDelivery.trackDownload(downloadId, deliveryBlobUrl)
    }

    this.#events.push(
      new BrowserDownloadDispatched({
        id: downloadId,
        config: config,
        tweetInfo: this.targetTweet,
        platform: this.platform,
        jobId,
        assetKey,
      })
    )
  }
}

/**
 * If the download api was failed downloadId would be `undefined` and lastError would be set.
 */
const isDownloadFailed = (
  downloadId: number | undefined
): downloadId is undefined => downloadId === undefined
