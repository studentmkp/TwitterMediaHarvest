/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import {
  type MediaFileDeliveryItemInit,
  downloadHistoryToDraft,
  makeDeliveryAssetKey,
} from '#domain/entities/deliveryJob'
import type { DownloadHistory } from '#domain/entities/downloadHistory'
import type { DomainEventPublisher } from '#domain/eventPublisher'
import ThreadsDownloadFailed from '#domain/events/ThreadsDownloadFailed'
import { threadsPostToDownloadHistory } from '#domain/factories/threadsPostToDownloadHistory'
import { threadsPostToThreadsMediaFiles } from '#domain/factories/threadsPostToThreadsMediaFiles'
import type { IDownloadHistoryRepository } from '#domain/repositories/downloadHistory'
import type {
  ISettingsRepository,
  ISettingsVORepository,
} from '#domain/repositories/settings'
import type { IThreadsPostCache } from '#domain/repositories/threadsPost'
import type { AsyncUseCase } from '#domain/useCases/base'
import type {
  DownloadMediaFileCommand,
  DownloaderBuilderMap,
} from '#domain/useCases/downloadMediaFile'
import { DownloadTarget } from '#domain/valueObjects/downloadTarget'
import type { FilenameSetting } from '#domain/valueObjects/filenameSetting'
import { ThreadsMediaType } from '#domain/valueObjects/threadsMedia'
import type { ThreadsMediaFile } from '#domain/valueObjects/threadsMediaFile'
import type { ThreadsPost } from '#domain/valueObjects/threadsPost'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import Platform from '#enums/platform'
import type { DownloadSettings } from '#schema'
import type { DeliveryCoordinator } from './deliveryCoordinator'

export type DownloadThreadsMediaCommand = {
  /** Post shortcode. */
  postId: string
  username: string
}

export type DownloadThreadsMediaResult = {
  isOk: boolean
  deliveryStatus?: DeliveryJobStatus
}

export type InfraProvider = {
  threadsPostCache: IThreadsPostCache
  downloadHistoryRepo: IDownloadHistoryRepository
  filenameSettingRepo: ISettingsVORepository<FilenameSetting>
  downloadSettingsRepo: ISettingsRepository<DownloadSettings>
  downloaderBuilder: DownloaderBuilderMap
  eventPublisher: DomainEventPublisher
  deliveryCoordinator?: DeliveryCoordinator
}

/**
 * Download the media of a Threads post that a page has already loaded
 * (see `CaptureThreadsResponseAndCache`).
 *
 * @fires ThreadsDownloadFailed - When the post is not cached, has no media,
 * the browser refuses a download, aria2 cannot be reached, or the download
 * cannot start.
 * Refreshing the page fills the cache.
 */
export class DownloadThreadsMedia implements AsyncUseCase<
  DownloadThreadsMediaCommand,
  DownloadThreadsMediaResult
> {
  constructor(readonly infra: InfraProvider) {}

  async process(
    command: DownloadThreadsMediaCommand
  ): Promise<DownloadThreadsMediaResult> {
    const { value: post, error } = await this.infra.threadsPostCache.get(
      command.postId
    )
    // eslint-disable-next-line no-console
    if (error) console.error(error)
    const result: DownloadThreadsMediaResult = post?.hasMedia
      ? await this.processDownload(command, post).catch(
          this.handleUnexpectedError
        )
      : { isOk: false, deliveryStatus: DeliveryJobStatus.Failed }

    if (!result.isOk) await this.publishFailure(command)
    return result
  }

  private handleUnexpectedError(error: unknown): DownloadThreadsMediaResult {
    // eslint-disable-next-line no-console
    console.error('An unexpected error occurred', error)
    return { isOk: false, deliveryStatus: DeliveryJobStatus.Failed }
  }

  private async publishFailure({
    postId,
    username,
  }: DownloadThreadsMediaCommand) {
    await this.infra.eventPublisher.publish(
      new ThreadsDownloadFailed({ shortcode: postId, username })
    )
  }

  private async processDownload(
    { postId, username }: DownloadThreadsMediaCommand,
    post: ThreadsPost
  ): Promise<DownloadThreadsMediaResult> {
    const { askWhereToSave, enableAria2 } =
      await this.infra.downloadSettingsRepo.get()

    if (!enableAria2 && this.infra.deliveryCoordinator) {
      const items = await this.createDeliveryItems(post)
      const historyDraft = downloadHistoryToDraft(
        threadsPostToDownloadHistory(post)
      )
      const deliveryStatus =
        await this.infra.deliveryCoordinator.startOrResumeJob({
          platform: Platform.Threads,
          postId,
          screenName: username,
          items,
          historyDraft,
        })
      return { isOk: true, deliveryStatus }
    }

    const buildDownloader = enableAria2
      ? this.infra.downloaderBuilder.aria2
      : this.infra.downloaderBuilder.browser
    const downloader = buildDownloader({
      // The downloader still speaks in tweets; the platform sets the aria2
      // referrer and lets an interrupted download be reported as Threads.
      targetTweet: new TweetInfo({ tweetId: postId, screenName: username }),
      shouldPrompt: askWhereToSave,
      platform: Platform.Threads,
    })
    const commands = await this.createDownloadCommands(post)

    const results = await Promise.allSettled(
      commands.map(command => downloader.process(command))
    )
    await this.infra.eventPublisher.publishAll(...downloader.events)

    const isOk = downloader.isOk && results.every(isFulfilled)
    if (isOk) await this.saveDownloadHistory(threadsPostToDownloadHistory(post))
    return {
      isOk,
      deliveryStatus: isOk
        ? DeliveryJobStatus.Completed
        : DeliveryJobStatus.Failed,
    }
  }

  /** Like the X download, a failure to record does not stop the download. */
  private async saveDownloadHistory(downloadHistory: DownloadHistory) {
    const error = await this.infra.downloadHistoryRepo.save(downloadHistory)
    // eslint-disable-next-line no-console
    if (error) console.error(error)
  }

  private async createDeliveryItems(
    post: ThreadsPost
  ): Promise<MediaFileDeliveryItemInit[]> {
    const filenameSetting = await this.infra.filenameSettingRepo.get()

    return threadsPostToThreadsMediaFiles(post).map(mediaFile => {
      const mediaType =
        mediaFile.mapBy(props => props.type) === ThreadsMediaType.Video
          ? 'video'
          : 'image'
      return {
        assetKey: makeDeliveryAssetKey(mediaType, mediaFile.serial),
        url: mediaFile.source,
        filename: filenameSetting.makeFilename(mediaFile),
        mediaType,
      }
    })
  }

  private async createDownloadCommands(
    post: ThreadsPost
  ): Promise<DownloadMediaFileCommand[]> {
    const filenameSetting = await this.infra.filenameSettingRepo.get()

    return threadsPostToThreadsMediaFiles(post)
      .map(mediaFileToDownloadTarget(filenameSetting))
      .map(target => ({ target }))
  }
}

const isFulfilled = <T>(
  result: PromiseSettledResult<T>
): result is PromiseFulfilledResult<T> => result.status === 'fulfilled'

const mediaFileToDownloadTarget =
  (filenameSetting: FilenameSetting) =>
  (mediaFile: ThreadsMediaFile): DownloadTarget =>
    new DownloadTarget({
      url: mediaFile.source,
      filename: filenameSetting.makeFilename(mediaFile),
    })
