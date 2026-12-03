/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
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
import type { ThreadsMediaFile } from '#domain/valueObjects/threadsMediaFile'
import type { ThreadsPost } from '#domain/valueObjects/threadsPost'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import Platform from '#enums/platform'
import type { DownloadSettings } from '#schema'

export type DownloadThreadsMediaCommand = {
  /** Post shortcode. */
  postId: string
  username: string
}

export type InfraProvider = {
  threadsPostCache: IThreadsPostCache
  downloadHistoryRepo: IDownloadHistoryRepository
  filenameSettingRepo: ISettingsVORepository<FilenameSetting>
  downloadSettingsRepo: ISettingsRepository<DownloadSettings>
  downloaderBuilder: DownloaderBuilderMap
  eventPublisher: DomainEventPublisher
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
  boolean
> {
  constructor(readonly infra: InfraProvider) {}

  async process(command: DownloadThreadsMediaCommand): Promise<boolean> {
    const { value: post, error } = await this.infra.threadsPostCache.get(
      command.postId
    )
    // eslint-disable-next-line no-console
    if (error) console.error(error)
    const isOk = post?.hasMedia
      ? await this.processDownload(command, post).catch(
          this.handleUnexpectedError
        )
      : false

    if (!isOk) await this.publishFailure(command)
    return isOk
  }

  private handleUnexpectedError(error: unknown): false {
    // eslint-disable-next-line no-console
    console.error('An unexpected error occurred', error)
    return false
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
  ) {
    const { askWhereToSave, enableAria2 } =
      await this.infra.downloadSettingsRepo.get()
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
    // Recorded only once dispatched, so a failed download can be retried.
    if (isOk) await this.saveDownloadHistory(threadsPostToDownloadHistory(post))
    return isOk
  }

  /** Like the X download, a failure to record does not stop the download. */
  private async saveDownloadHistory(downloadHistory: DownloadHistory) {
    const error = await this.infra.downloadHistoryRepo.save(downloadHistory)
    // eslint-disable-next-line no-console
    if (error) console.error(error)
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
