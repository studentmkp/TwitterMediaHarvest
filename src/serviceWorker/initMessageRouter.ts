/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DownloaderBuilderMap } from '#domain/useCases/downloadMediaFile'
import Platform from '#enums/platform'
import { getEventPublisher } from '#infra/eventPublisher'
import { Aria2DownloadMediaFile } from '#infra/useCases/aria2DownloadMediaFile'
import { BrowserDownloadMediaFile } from '#infra/useCases/browserDownloadMediaFile'
import { WebExtAction } from '#libs/webExtMessage'
import {
  blobUrlDelivery,
  deliveryCoordinator,
  deliveryJobRepo,
  downloadHistoryRepo,
  downloadSettingsRepo,
  featureSettingsRepo,
  filenameSettingsRepo,
  graphqlContractRepo,
  mediaPipeline,
  nativeFetchTweetSolution,
  threadsPostCache,
  tweetResponseCache,
} from '#provider'
import captureGraphQLContractHandler from './messageHandlers/captureGraphQLContract'
import captureResponseHandler from './messageHandlers/captureResponse'
import captureThreadsResponseHandler from './messageHandlers/captureThreadsResponse'
import checkDownloadHistoryHandler from './messageHandlers/checkDownloadHistory'
import downloadMessageHandler from './messageHandlers/downloadMediaHandler'
import downloadThreadsMediaHandler from './messageHandlers/downloadThreadsMedia'
import { type MessageRouter } from './messageRouter'

const eventPublisher = getEventPublisher()

const downloaderBuilder: DownloaderBuilderMap = {
  aria2: params =>
    new Aria2DownloadMediaFile(params.targetTweet, params.platform),
  browser: params =>
    new BrowserDownloadMediaFile(
      params.targetTweet,
      params.shouldPrompt,
      params.platform,
      params.platform === Platform.X
        ? {
            embedMetadata: params.embedMetadata,
            mediaPipeline,
            blobUrlDelivery,
          }
        : undefined
    ),
}

export const initMessageRouter = (router: MessageRouter): MessageRouter =>
  router
    .route(
      WebExtAction.DownloadMedia,
      downloadMessageHandler({
        eventPublisher,
        downloadHistoryRepo,
        downloadSettingsRepo,
        filenameSettingRepo: filenameSettingsRepo,
        featureSettingsRepo,
        downloaderBuilder,
        tweetCacheRepo: tweetResponseCache,
        solutionProvider: () => nativeFetchTweetSolution,
        deliveryCoordinator,
      })
    )
    .route(
      WebExtAction.CheckDownloadHistory,
      checkDownloadHistoryHandler({ downloadHistoryRepo, deliveryJobRepo })
    )
    .route(
      WebExtAction.CaptureResponse,
      captureResponseHandler({ tweetResponseCache })
    )
    .route(
      WebExtAction.CaptureGraphQLContract,
      captureGraphQLContractHandler({ graphqlContractRepo })
    )
    .route(
      WebExtAction.CaptureThreadsResponse,
      captureThreadsResponseHandler({ threadsPostCache })
    )
    .route(
      WebExtAction.DownloadThreadsMedia,
      downloadThreadsMediaHandler({
        threadsPostCache,
        downloadHistoryRepo,
        filenameSettingRepo: filenameSettingsRepo,
        downloadSettingsRepo,
        eventPublisher,
        downloaderBuilder,
        deliveryCoordinator,
      })
    )
