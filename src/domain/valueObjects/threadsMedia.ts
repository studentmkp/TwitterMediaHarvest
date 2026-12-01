/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { ValueObject } from './base'

export const enum ThreadsMediaType {
  Image = 'image',
  Video = 'video',
}

export type ThreadsMediaProps = {
  type: ThreadsMediaType
  /** Position in the post, start from 0. */
  index: number
  /** The best quality source of the media. */
  url: string
  altText?: string
}

export class ThreadsMedia extends ValueObject<ThreadsMediaProps> {
  get isVideo() {
    return this.props.type === ThreadsMediaType.Video
  }

  static create(props: ThreadsMediaProps) {
    return new ThreadsMedia(props)
  }
}
