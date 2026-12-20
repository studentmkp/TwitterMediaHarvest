/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import Platform from '#enums/platform'
import { ValueObject } from './base'
import type { MediaMetadata } from './mediaMetadata'
import type { NamableMediaFile } from './namableMediaFile'
import type { TweetUser } from './tweetUser'

type TweetMediaFileProps = {
  type: 'image' | 'thumbnail' | 'video'
  tweetUser: TweetUser
  tweetId: string
  source: string
  createdAt: Date
  /**
   * Start from 1.
   */
  serial: number
  hash: string
  /**
   * Start with '.'
   * @example `.jpg`, `.png`, `.mp4`
   */
  ext: string
  hlsUrl?: string
  mp4Bitrate?: number
  metadata?: MediaMetadata
}

export class TweetMediaFile
  extends ValueObject<TweetMediaFileProps>
  implements NamableMediaFile
{
  get account(): string {
    return this.props.tweetUser.mapBy(props => props.screenName)
  }

  get accountId(): string {
    return this.props.tweetUser.mapBy(props => props.userId)
  }

  get postId(): string {
    return this.props.tweetId
  }

  get serial(): number {
    return this.props.serial
  }

  get hash(): string {
    return this.props.hash
  }

  get ext(): string {
    return this.props.ext
  }

  get createdAt(): Date {
    return this.props.createdAt
  }

  get platform(): Platform {
    return Platform.X
  }

  get isVideo(): boolean {
    return this.props.type === 'video'
  }

  get isThumbnail(): boolean {
    return this.props.type === 'thumbnail'
  }

  static create(props: TweetMediaFileProps) {
    return new TweetMediaFile(props)
  }
}
