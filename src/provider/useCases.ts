/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { CheckDownloadWasTriggeredBySelf } from '#domain/useCases/checkDownloadWasTriggeredBySelf'
import Platform from '#enums/platform'
import { DownloadScheduler } from '#infra/delivery/downloadScheduler'
import { RetryScheduler } from '#infra/delivery/retryScheduler'
import { getEventPublisher } from '#infra/eventPublisher'
import { BlobUrlDelivery } from '#infra/media/blobUrlDelivery'
import { MediaPipeline } from '#infra/media/mediaPipeline'
import { BrowserDownloadFile } from '#infra/useCases/browserDownloadFile'
import { BrowserDownloadMediaFile } from '#infra/useCases/browserDownloadMediaFile'
import { NativeFetchTweetSolution } from '#infra/useCases/nativeFetchTweetSolution'
import { SearchDownloadHistoryFromIDB } from '#infra/useCases/searchDownloadHistoryFromIDB'
import { SearchTweetIdsByHashtagsFromIDB } from '#infra/useCases/searchTweetIdsByHashtagsFromIDB'
import { downloadIDB } from '#libs/idb/download/db'
import { DeliveryCoordinator } from '../applicationUseCases/deliveryCoordinator'
import { ReconcileDownloads } from '../applicationUseCases/reconcileDownloads'
import { tweetResponseCache } from './caches'
import { xApiClient } from './client'
import {
  deliveryJobRepo,
  downloadHistoryRepo,
  downloadRecordRepo,
  downloadRepo,
  downloadSettingsRepo,
  featureSettingsRepo,
  filenameSettingsRepo,
  graphqlContractRepo,
  solutionQuotaRepo,
  xTokenRepo,
} from './repos'
import { runtime } from 'webextension-polyfill'

export const mediaPipeline = new MediaPipeline()
export const blobUrlDelivery = new BlobUrlDelivery()

export const searchDownloadHistory = new SearchDownloadHistoryFromIDB(
  downloadIDB
)
export const searchTweetIdsByHashtags = new SearchTweetIdsByHashtagsFromIDB(
  downloadIDB
)

export const browserDownloadFile = new BrowserDownloadFile()
export const checkDownloadIsOwnBySelf = new CheckDownloadWasTriggeredBySelf(
  runtime.id
)

export const nativeFetchTweetSolution = new NativeFetchTweetSolution(
  {
    xApiClient: xApiClient,
    xTokenRepo: xTokenRepo,
    solutionQuotaRepo: solutionQuotaRepo,
    graphqlContractRepo: graphqlContractRepo,
  },
  { quotaThreshold: 10, reservedQuota: 10 }
)

export const downloadScheduler = new DownloadScheduler()

export const retryScheduler = new RetryScheduler({
  onDue: async () => {
    await deliveryCoordinator.processDueRetries()
  },
})

export const deliveryCoordinator = new DeliveryCoordinator({
  deliveryJobRepo,
  downloadHistoryRepo,
  downloadRecordRepo,
  downloadRepo,
  downloadSettingsRepo,
  featureSettingsRepo,
  filenameSettingRepo: filenameSettingsRepo,
  tweetCacheRepo: tweetResponseCache,
  solutionProvider: () => nativeFetchTweetSolution,
  invalidateNativeTweetCache: tweetId =>
    nativeFetchTweetSolution.invalidateTweet(tweetId),
  downloaderBuilder: params =>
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
  eventPublisher: getEventPublisher(),
  downloadScheduler,
  retryScheduler,
})

export const reconcileDownloads = new ReconcileDownloads({
  deliveryJobRepo,
  downloadRecordRepo,
  downloadRepo,
  deliveryCoordinator,
  downloadScheduler,
  retryScheduler,
  eventPublisher: getEventPublisher(),
  blobUrlDelivery,
})
