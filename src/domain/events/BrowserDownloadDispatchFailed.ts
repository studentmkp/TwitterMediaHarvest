/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { TweetInfo } from '#domain/valueObjects/tweetInfo'
import type Platform from '#enums/platform'
import { DomainEvent } from './base'

type BrowserDownloadDispatchFailedInitParams = {
  reason: Error | string
  tweetInfo: TweetInfo
  jobId?: string
  assetKey?: string
  platform?: Platform
  httpStatus?: number
  isNetworkError?: boolean
}

/**
 * The browser refused to start a download, so there is no download to follow.
 * A download that fails after the browser took it is a `DownloadFailed`.
 */
export default class BrowserDownloadDispatchFailed
  extends DomainEvent
  implements BrowserDownloadDispatchFailedEvent
{
  readonly reason: Error | string
  readonly tweetInfo: TweetInfo
  readonly jobId?: string
  readonly assetKey?: string
  readonly platform?: Platform
  readonly httpStatus?: number
  readonly isNetworkError?: boolean

  constructor(params: BrowserDownloadDispatchFailedInitParams) {
    super('download:status:dispatch-failed:browser')
    this.reason = params.reason
    this.tweetInfo = params.tweetInfo
    this.jobId = params.jobId
    this.assetKey = params.assetKey
    this.platform = params.platform
    this.httpStatus = params.httpStatus
    this.isNetworkError = params.isNetworkError
  }
}
