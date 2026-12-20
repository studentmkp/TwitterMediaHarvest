/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type Platform from '#enums/platform'
import { ValueObject } from './base'
import type { DownloadConfig } from './downloadConfig'
import type { TweetInfo } from './tweetInfo'

type DownloadRecordProps = {
  downloadId: number
  /** Decides how an interrupted download is reported. */
  platform: Platform
  /** For a Threads download: the post shortcode and the author's username. */
  tweetInfo: TweetInfo
  downloadConfig: DownloadConfig
  recordedAt: Date
  jobId?: string
  assetKey?: string
}

export class DownloadRecord extends ValueObject<DownloadRecordProps> {}
