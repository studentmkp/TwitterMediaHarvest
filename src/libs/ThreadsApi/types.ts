/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/** `media_type` of a Threads post or carousel item. */
export const enum ThreadsMediaCode {
  Image = 1,
  Video = 2,
  Carousel = 8,
  /** A text post: it has no media of its own. */
  Text = 19,
}

export type ImageCandidate = {
  width: number
  height: number
  url: string
}

export type VideoVersion = {
  type?: number
  width: number
  height: number
  url: string
}

export type MediaItem = {
  media_type: number
  image_versions2?: { candidates: ImageCandidate[] } | null
  video_versions?: VideoVersion[] | null
  accessibility_caption?: string | null
}

export type User = {
  pk: string
  username: string
  full_name?: string | null
}

/** A media item that may be a carousel of media items. */
export type MediaContainer = MediaItem & {
  /** Each item is a `MediaItem` once validated on its own. */
  carousel_media?: unknown[] | null
}

export type Post = MediaContainer & {
  pk: string
  code: string
  taken_at: number
  user: User
  caption?: { text?: string | null } | null
  text_post_app_info?: {
    /**
     * Set on a text post that shows a linked post's media inline
     * (e.g. an Instagram reel). Validated on its own.
     */
    linked_inline_media?: unknown
    share_info?: {
      /** Set on a repost: the post that was reposted. */
      reposted_post?: unknown
    } | null
  } | null
}
