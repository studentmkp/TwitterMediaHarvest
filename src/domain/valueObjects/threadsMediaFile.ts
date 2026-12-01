/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import Platform from '#enums/platform'
import { ValueObject } from './base'
import type { NamableMediaFile } from './namableMediaFile'
import type { ThreadsAuthor } from './threadsAuthor'
import type { ThreadsMediaType } from './threadsMedia'

type ThreadsMediaFileProps = {
  type: ThreadsMediaType
  author: ThreadsAuthor
  shortcode: string
  source: string
  createdAt: Date
  /**
   * Start from 1.
   */
  serial: number
  hash: string
  /**
   * Start with '.'
   * @example `.jpg`, `.webp`, `.mp4`
   */
  ext: string
}

export class ThreadsMediaFile
  extends ValueObject<ThreadsMediaFileProps>
  implements NamableMediaFile
{
  get account(): string {
    return this.props.author.username
  }

  get accountId(): string {
    return this.props.author.userId
  }

  get postId(): string {
    return this.props.shortcode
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
    return Platform.Threads
  }

  get source(): string {
    return this.props.source
  }

  static create(props: ThreadsMediaFileProps) {
    return new ThreadsMediaFile(props)
  }
}
