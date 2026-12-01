/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { DownloadHistoryTweetUser } from '#domain/valueObjects/downloadHistoryTweetUser'
import MediaType from '#enums/mediaType'
import Platform from '#enums/platform'
import { Entity, EntityId } from './base'

export class DownloadHistoryId extends EntityId<string> {
  /**
   * X keeps the bare tweet id so existing history stays valid;
   * other platforms are prefixed with the platform, e.g. `threads:<shortcode>`.
   */
  static fromPost(platform: Platform, postId: string) {
    return new DownloadHistoryId(
      platform === Platform.X ? postId : `${platform}:${postId}`
    )
  }
}

type DownloadHistoryProps = {
  platform: Platform
  tweetUser: DownloadHistoryTweetUser
  mediaType: MediaType
  hashtags: string[]
  thumbnail?: string

  tweetTime: Date
  downloadTime: Date
}

export class DownloadHistory extends Entity<
  DownloadHistoryId,
  DownloadHistoryProps
> {
  /** The id of the post on its platform, without the platform prefix. */
  get postId(): string {
    const prefix = `${this.props.platform}:`
    return this.id.value.startsWith(prefix)
      ? this.id.value.slice(prefix.length)
      : this.id.value
  }
}
