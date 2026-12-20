/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DownloadConfig } from '#domain/valueObjects/downloadConfig'
import type { DownloadTarget } from '#domain/valueObjects/downloadTarget'
import type { TweetInfo } from '#domain/valueObjects/tweetInfo'
import type Platform from '#enums/platform'
import type { AsyncUseCase } from './base'

export type DownloadMediaFileCommand = {
  target: DownloadTarget | DownloadConfig
  jobId?: string
  assetKey?: string
}

export interface DownloadMediaFileUseCase
  extends AsyncUseCase<DownloadMediaFileCommand, void>, DomainEventSource {
  isOk: boolean
}

type BuilderParams = {
  targetTweet: TweetInfo
  shouldPrompt: boolean
  platform: Platform
  embedMetadata?: boolean
}

export type DownloadMediaFileUseCaseBuilder = (
  params: BuilderParams
) => DownloadMediaFileUseCase

/** One builder per download method; `enableAria2` picks which one is used. */
export type DownloaderBuilderMap = {
  browser: DownloadMediaFileUseCaseBuilder
  aria2: DownloadMediaFileUseCaseBuilder
}
