/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { ThreadsMedia } from '#domain/valueObjects/threadsMedia'
import { ThreadsMediaFile } from '#domain/valueObjects/threadsMediaFile'
import type { ThreadsPost } from '#domain/valueObjects/threadsPost'
import type { Factory } from './base'
import path from 'path'

export const threadsPostToThreadsMediaFiles: Factory<
  ThreadsPost,
  ThreadsMediaFile[]
> = post => post.medias.map(mediaFromPostToThreadsMediaFile(post))

const mediaFromPostToThreadsMediaFile =
  (post: ThreadsPost): Factory<ThreadsMedia, ThreadsMediaFile> =>
  media =>
    media.mapBy(({ url, index, type }) => {
      const { name, ext } = path.parse(new URL(url).pathname)

      return ThreadsMediaFile.create({
        type,
        author: post.author,
        shortcode: post.shortcode,
        createdAt: post.mapBy(props => props.createdAt),
        source: url,
        serial: index + 1,
        hash: name,
        ext,
      })
    })
