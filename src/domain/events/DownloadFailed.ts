/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DownloadConfig } from '#domain/valueObjects/downloadConfig'
import type { TweetInfo } from '#domain/valueObjects/tweetInfo'
import DownloadBaseEvent from './Download'

type DownloadFailedInitParams = {
  downloadId: number
  reason: string
  tweetInfo: TweetInfo
  downloadConfig: DownloadConfig
}

/**
 * The download of a tweet's media file failed after the browser took it.
 * A failed Threads download is a `ThreadsDownloadFailed` instead.
 */
export default class DownloadFailed
  extends DownloadBaseEvent
  implements DownloadFailedEvent
{
  readonly reason: string
  readonly tweetInfo: TweetInfo
  readonly downloadConfig: DownloadConfig

  constructor(params: DownloadFailedInitParams) {
    super('download:status:failed', params.downloadId)
    this.reason = params.reason
    this.tweetInfo = params.tweetInfo
    this.downloadConfig = params.downloadConfig
  }
}
