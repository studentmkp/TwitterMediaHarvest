/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import MediaType from '#enums/mediaType'
import { ValueObject } from './base'
import type { ThreadsAuthor } from './threadsAuthor'
import type { ThreadsMedia } from './threadsMedia'

export type ThreadsPostProps = {
  /** Threads post pk. */
  id: string
  /** The shortcode in the post url, e.g. `/@zuck/post/{shortcode}`. */
  shortcode: string
  createdAt: Date
  content: string
  author: ThreadsAuthor
  medias: ThreadsMedia[]
}

export class ThreadsPost extends ValueObject<ThreadsPostProps> {
  get id() {
    return this.props.id
  }

  get shortcode() {
    return this.props.shortcode
  }

  get author() {
    return this.props.author
  }

  get medias() {
    return this.props.medias
  }

  get hasMedia() {
    return this.props.medias.length > 0
  }

  get mediaType(): MediaType {
    const videoCount = this.props.medias.filter(media => media.isVideo).length
    if (videoCount === 0) return MediaType.Image
    if (videoCount === this.props.medias.length) return MediaType.Video
    return MediaType.Mixed
  }

  static create(props: ThreadsPostProps) {
    return new ThreadsPost(props)
  }
}
