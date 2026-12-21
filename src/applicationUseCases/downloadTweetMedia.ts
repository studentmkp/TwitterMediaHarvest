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
import TweetApiFailed from '#domain/events/TweetApiFailed'
import TweetParsingFailed from '#domain/events/TweetParsingFailed'
import {
  type DomFallbackTweetInput,
  domFallbackToTweet,
} from '#domain/factories/domFallbackToTweet'
import { tweetToDownloadHistory } from '#domain/factories/tweetToDownloadHistory'
import { tweetToAvailableTweetMediaFiles } from '#domain/factories/tweetToTweetMediaFiles'
import type { ICache } from '#domain/repositories/cache'
import type { IDownloadHistoryRepository } from '#domain/repositories/downloadHistory'
import type {
  ISettingsRepository,
  ISettingsVORepository,
} from '#domain/repositories/settings'
import type { AsyncUseCase } from '#domain/useCases/base'
import type {
  DownloadMediaFileCommand,
  DownloaderBuilderMap,
} from '#domain/useCases/downloadMediaFile'
import type {
  FetchTweetSolution,
  SolutionStatistics,
  TransactionIdProvider,
} from '#domain/useCases/fetchTweetSolution'
import {
  FetchTweetSolutionError,
  InsufficientQuota,
  NoValidSolutionToken,
  TweetIsNotFound,
  TweetProcessingError,
  isTransactionIdConsumer,
} from '#domain/useCases/fetchTweetSolution'
import { DownloadTarget } from '#domain/valueObjects/downloadTarget'
import type { FilenameSetting } from '#domain/valueObjects/filenameSetting'
import type { Tweet } from '#domain/valueObjects/tweet'
import type { TweetInfo } from '#domain/valueObjects/tweetInfo'
import type { TweetMediaFile } from '#domain/valueObjects/tweetMediaFile'
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import Platform from '#enums/platform'
import { setDuration } from '#helpers/time'
import type { DownloadSettings, FeatureSettings } from '#schema'
import { isErrorResult, isSuccessResult } from '#utils/result'
import type { DeliveryCoordinator } from './deliveryCoordinator'
import { metrics } from '@sentry/browser'

export type DownloadTweetMediaCommand = {
  tweetInfo: TweetInfo
  domFallback?: DomFallbackTweetInput
  xTransactionIdProvider?: TransactionIdProvider
}

export type DownloadTweetMediaResult = {
  isOk: boolean
  deliveryStatus?: DeliveryJobStatus
}

export type InfraProvider = {
  downloadHistoryRepo: IDownloadHistoryRepository
  filenameSettingRepo: ISettingsVORepository<FilenameSetting>
  downloadSettingsRepo: ISettingsRepository<DownloadSettings>
  featureSettingsRepo: ISettingsRepository<FeatureSettings>
  tweetCacheRepo: ICache<Tweet>
  downloaderBuilder: DownloaderBuilderMap
  eventPublisher: DomainEventPublisher
  solutionProvider: () => FetchTweetSolution
  deliveryCoordinator?: DeliveryCoordinator
}

/**
 * Download the media of a tweet, from the cache when the page has loaded it.
 *
 * For browser downloads managed by `DeliveryCoordinator`, history is written
 * only once every Media File completes with valid bytes (`fileSize > 0`).
 * For Aria2 downloads, dispatch still records history immediately.
 */
export class DownloadTweetMedia implements AsyncUseCase<
  DownloadTweetMediaCommand,
  DownloadTweetMediaResult
> {
  constructor(readonly infra: InfraProvider) {}

  async process({
    tweetInfo,
    domFallback,
    xTransactionIdProvider,
  }: DownloadTweetMediaCommand): Promise<DownloadTweetMediaResult> {
    if (__METRICS__) metrics.count('usecase.downloadTweetMedia.invoked', 1)

    const shouldBypassCache =
      (await this.infra.deliveryCoordinator?.shouldBypassCacheForPost(
        Platform.X,
        tweetInfo.tweetId
      )) ?? false

    if (shouldBypassCache) {
      await this.infra.tweetCacheRepo.remove(tweetInfo.tweetId)
    } else {
      const cachedTweet = await this.getCachedTweet(tweetInfo)
      if (cachedTweet) {
        return this.downloadFromCache(
          tweetInfo,
          cachedTweet,
          xTransactionIdProvider
        )
      }
    }

    if (__METRICS__) metrics.count('usecase.downloadTweetMedia.cacheMiss', 1)
    const solution = this.infra.solutionProvider()
    const solutionDuration = setDuration()
    const tweetResult = isTransactionIdConsumer(solution)
      ? await solution.process({
          tweetId: tweetInfo.tweetId,
          bypassCache: shouldBypassCache,
          transactionIdProvider: xTransactionIdProvider,
        })
      : await solution.process({
          tweetId: tweetInfo.tweetId,
          bypassCache: shouldBypassCache,
        })

    if (__METRICS__) {
      metrics.count(
        isSuccessResult(tweetResult)
          ? 'usecase.downloadTweetMedia.solution.success'
          : 'usecase.downloadTweetMedia.solution.failed',
        1
      )
      metrics.distribution(
        'usecase.downloadTweetMedia.solution.duration',
        solutionDuration.end(),
        { unit: 'millisecond' }
      )
    }
    await this.infra.eventPublisher.publishAll(...solution.events)
    await this.reportSolutionStatistics(solution.statistics)

    if (isErrorResult(tweetResult)) {
      if (canUseDomFallback(domFallback)) {
        if (__METRICS__)
          metrics.count('usecase.downloadTweetMedia.domFallback.used', 1)
        if (__DEV__)
          // eslint-disable-next-line no-console
          console.debug(
            `Fallback to DOM snapshot for tweet (id: ${tweetInfo.tweetId})`
          )

        const fallbackTweet = domFallbackToTweet(tweetInfo, domFallback)
        return this.processDownload(
          tweetInfo,
          fallbackTweet,
          xTransactionIdProvider
        )
      }

      return this.failDownload(tweetResult.error, tweetInfo)
    }

    return this.processDownload(
      tweetInfo,
      tweetResult.value,
      xTransactionIdProvider
    )
  }

  private async getCachedTweet(
    tweetInfo: TweetInfo
  ): Promise<Tweet | undefined> {
    const { value: tweet } = await this.infra.tweetCacheRepo.get(
      tweetInfo.tweetId
    )
    return tweet
  }

  private async downloadFromCache(
    tweetInfo: TweetInfo,
    tweet: Tweet,
    xTransactionIdProvider?: TransactionIdProvider
  ): Promise<DownloadTweetMediaResult> {
    if (__METRICS__) metrics.count('usecase.downloadTweetMedia.cacheHit', 1)
    if (__DEV__)
      // eslint-disable-next-line no-console
      console.debug(`Get tweet from injection cache (id: ${tweet.id})`)

    return this.processDownload(tweetInfo, tweet, xTransactionIdProvider)
  }

  private async processDownload(
    tweetInfo: TweetInfo,
    tweet: Tweet,
    xTransactionIdProvider?: TransactionIdProvider
  ): Promise<DownloadTweetMediaResult> {
    const downloadSettings = await this.infra.downloadSettingsRepo.get()

    if (!downloadSettings.enableAria2 && this.infra.deliveryCoordinator) {
      const items = await this.createDeliveryItems(tweet)
      const historyDraft = downloadHistoryToDraft(tweetToDownloadHistory(tweet))
      const deliveryStatus =
        await this.infra.deliveryCoordinator.startOrResumeJob({
          platform: Platform.X,
          postId: tweetInfo.tweetId,
          screenName: tweetInfo.screenName,
          items,
          historyDraft,
          xTransactionIdProvider,
        })

      if (__METRICS__) {
        metrics.count('usecase.downloadTweetMedia.success', 1)
      }

      return { isOk: true, deliveryStatus }
    }

    const downloader = await this.buildDownloader(tweetInfo, downloadSettings)
    const downloadCommands = await this.createDownloadCommands(tweet)

    const results = await Promise.allSettled(
      downloadCommands.map(command => downloader.process(command))
    )

    await this.infra.eventPublisher.publishAll(...downloader.events)
    const isOk = downloader.isOk && results.every(isFulfilled)
    if (isOk) await this.saveDownloadHistory(tweetToDownloadHistory(tweet))

    if (__METRICS__)
      if (isOk) {
        metrics.count('usecase.downloadTweetMedia.success', 1)
      } else {
        metrics.count('usecase.downloadTweetMedia.failed', 1, {
          attributes: { tweetId: tweetInfo.tweetId },
        })
      }

    return {
      isOk,
      deliveryStatus: isOk
        ? DeliveryJobStatus.Completed
        : DeliveryJobStatus.Failed,
    }
  }

  private async createDeliveryItems(
    tweet: Tweet
  ): Promise<MediaFileDeliveryItemInit[]> {
    const filenameSetting = await this.infra.filenameSettingRepo.get()
    const { includeVideoThumbnail } = await this.infra.featureSettingsRepo.get()
    const thumbnailShouldBeIncluded = (mediaFile: TweetMediaFile) =>
      includeVideoThumbnail || !mediaFile.isThumbnail

    return tweetToAvailableTweetMediaFiles(tweet)
      .filter(thumbnailShouldBeIncluded)
      .map(mediaFile => {
        const mediaType = mediaFile.mapBy(props => props.type)
        const hlsUrl = mediaFile.mapBy(props => props.hlsUrl)
        const mp4Bitrate = mediaFile.mapBy(props => props.mp4Bitrate)
        const metadata = mediaFile.mapBy(props => props.metadata)
        return {
          assetKey: makeDeliveryAssetKey(mediaType, mediaFile.serial),
          url: mediaFile.mapBy(props => props.source),
          filename: filenameSetting.makeFilename(mediaFile),
          mediaType,
          ...(hlsUrl ? { hlsUrl } : {}),
          ...(mp4Bitrate !== undefined ? { mp4Bitrate } : {}),
          ...(metadata ? { metadata: metadata.mapBy(props => props) } : {}),
        }
      })
  }

  private async createDownloadCommands(tweet: Tweet) {
    const filenameSetting = await this.infra.filenameSettingRepo.get()
    const { includeVideoThumbnail } = await this.infra.featureSettingsRepo.get()
    const thumbnaildShouldBeIncluded = (mediaFile: TweetMediaFile) =>
      includeVideoThumbnail || !mediaFile.isThumbnail

    return tweetToAvailableTweetMediaFiles(tweet)
      .filter(thumbnaildShouldBeIncluded)
      .map(tweetMediaFileToDownloadTargetWithFilenameSettting(filenameSetting))
      .map(downloadTargetToDownloadCommand)
  }

  private async failDownload(
    error: FetchTweetSolutionError,
    tweetInfo: TweetInfo
  ): Promise<DownloadTweetMediaResult> {
    if (error instanceof NoValidSolutionToken) {
      const errorCode = ensureErrorHasCode(error?.cause) ?? 401
      await this.infra.eventPublisher.publish(
        new TweetApiFailed(tweetInfo, errorCode)
      )
    } else if (error instanceof TweetIsNotFound) {
      const errorCode = ensureErrorHasCode(error?.cause) ?? 404
      await this.infra.eventPublisher.publish(
        new TweetApiFailed(tweetInfo, errorCode)
      )
    } else if (error instanceof InsufficientQuota) {
      if (error.isInternalControl === false)
        await this.infra.eventPublisher.publish(
          new TweetApiFailed(tweetInfo, 429)
        )
    } else if (error instanceof TweetProcessingError) {
      await this.infra.eventPublisher.publish(new TweetParsingFailed(tweetInfo))
    } else {
      // TODO: Handle other errors
      // eslint-disable-next-line no-console
      console.error('An unexpected error occurred', error)
    }

    if (__METRICS__)
      metrics.count('usecase.downloadTweetMedia.failed', 1, {
        attributes: { error: error.name, tweetId: tweetInfo.tweetId },
      })

    return { isOk: false, deliveryStatus: DeliveryJobStatus.Failed }
  }

  private async saveDownloadHistory(downloadHistory: DownloadHistory) {
    const saveHistoryError =
      await this.infra.downloadHistoryRepo.save(downloadHistory)
    if (saveHistoryError) {
      // eslint-disable-next-line no-console
      console.error(saveHistoryError)
    }
  }

  private async buildDownloader(
    tweetInfo: TweetInfo,
    downloadSettings: DownloadSettings
  ) {
    const { enableAria2, askWhereToSave } = downloadSettings
    const { embedMetadata } = await this.infra.featureSettingsRepo.get()

    const buildDownloaderWith = enableAria2
      ? this.infra.downloaderBuilder.aria2
      : this.infra.downloaderBuilder.browser

    return buildDownloaderWith({
      targetTweet: tweetInfo,
      shouldPrompt: askWhereToSave,
      platform: Platform.X,
      embedMetadata,
    })
  }

  private async reportSolutionStatistics(statistics: SolutionStatistics) {
    // TODO: report statistics
    // eslint-disable-next-line no-console
    if (__DEV__) console.debug('Solution stats\n', JSON.stringify(statistics))
  }
}

const canUseDomFallback = (
  domFallback?: DomFallbackTweetInput
): domFallback is DomFallbackTweetInput =>
  Boolean(domFallback && !domFallback.hasVideo && domFallback.images.length > 0)

const isFulfilled = <T>(
  result: PromiseSettledResult<T>
): result is PromiseFulfilledResult<T> => result.status === 'fulfilled'

const tweetMediaFileToDownloadTargetWithFilenameSettting =
  (filenameSetting: FilenameSetting) =>
  (mediaFile: TweetMediaFile): DownloadTarget => {
    const mediaType = mediaFile.mapBy(props => props.type)
    return new DownloadTarget({
      url: mediaFile.mapBy(props => props.source),
      filename: filenameSetting.makeFilename(mediaFile),
      assetKey: makeDeliveryAssetKey(mediaType, mediaFile.serial),
      mediaType,
      ...(mediaFile.mapBy(props => props.hlsUrl)
        ? { hlsUrl: mediaFile.mapBy(props => props.hlsUrl) }
        : {}),
      ...(mediaFile.mapBy(props => props.mp4Bitrate) !== undefined
        ? { mp4Bitrate: mediaFile.mapBy(props => props.mp4Bitrate) }
        : {}),
      ...(mediaFile.mapBy(props => props.metadata)
        ? { metadata: mediaFile.mapBy(props => props.metadata) }
        : {}),
    })
  }

const downloadTargetToDownloadCommand = (
  target: DownloadTarget
): DownloadMediaFileCommand => ({ target })

const ensureErrorHasCode = (cause: unknown): number | undefined => {
  if (!cause) return undefined

  if (typeof cause === 'object') {
    if ('code' in cause && typeof cause.code === 'number') {
      return cause.code
    }

    if ('statusCode' in cause && typeof cause.statusCode === 'number') {
      return cause.statusCode
    }
  }

  return undefined
}
