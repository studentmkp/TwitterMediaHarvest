/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { ThreadsAuthor } from '#domain/valueObjects/threadsAuthor'
import {
  ThreadsMedia,
  ThreadsMediaType,
} from '#domain/valueObjects/threadsMedia'
import { ThreadsPost } from '#domain/valueObjects/threadsPost'
import {
  type ImageCandidate,
  type MediaContainer,
  type MediaItem,
  type Post,
  ThreadsMediaCode,
  type VideoVersion,
} from '../types'
import Joi from 'joi'

const sizedSourceSchema = Joi.object({
  width: Joi.number().required(),
  height: Joi.number().required(),
  url: Joi.string().required(),
}).unknown(true)

const mediaItemKeys = {
  media_type: Joi.number().required(),
  image_versions2: Joi.object({
    candidates: Joi.array().items(sizedSourceSchema).required(),
  })
    .unknown(true)
    .allow(null),
  video_versions: Joi.array().items(sizedSourceSchema).allow(null),
  accessibility_caption: Joi.string().allow(null, ''),
}

const mediaItemSchema = Joi.object<MediaItem>(mediaItemKeys).unknown(true)

const carouselMediaKey = {
  // Items are validated one by one in `mediaItemsOf`, so a broken item is
  // skipped instead of failing the whole post.
  carousel_media: Joi.array().allow(null),
}

const mediaContainerSchema = Joi.object<MediaContainer>({
  ...mediaItemKeys,
  ...carouselMediaKey,
}).unknown(true)

const postSchema: Joi.ObjectSchema<Post> = Joi.object({
  ...mediaItemKeys,
  pk: Joi.string().required(),
  code: Joi.string().required(),
  taken_at: Joi.number().required(),
  user: Joi.object({
    pk: Joi.string().required(),
    username: Joi.string().required(),
    full_name: Joi.string().allow(null, ''),
  })
    .unknown(true)
    .required(),
  caption: Joi.object({ text: Joi.string().allow(null, '') })
    .unknown(true)
    .allow(null),
  ...carouselMediaKey,
}).unknown(true)

const asMediaItem = (item: unknown): MediaItem | undefined => {
  const { value, error } = mediaItemSchema.validate(item)
  return error ? undefined : value
}

const asMediaContainer = (item: unknown): MediaContainer | undefined => {
  if (item === null || item === undefined) return undefined
  const { value, error } = mediaContainerSchema.validate(item)
  return error ? undefined : value
}

/** Cheap check before running the schema on every object of a payload. */
const looksLikePost = (node: Record<string, unknown>) =>
  'code' in node && 'media_type' in node && 'pk' in node && 'taken_at' in node

const isRecord = (node: unknown): node is Record<string, unknown> =>
  typeof node === 'object' && node !== null

/**
 * Collect every Threads post in a payload, wherever it is nested
 * (e.g. `data.media` of a post page or `posts.edges[].node` of a thread).
 * Carousel items are part of their post, not posts of their own.
 */
const findPosts = (node: unknown, found: Post[] = []): Post[] => {
  if (Array.isArray(node)) {
    for (const child of node) findPosts(child, found)
    return found
  }
  if (!isRecord(node)) return found

  if (looksLikePost(node)) {
    const { value, error } = postSchema.validate(node)
    if (!error) found.push(value)
  }

  for (const [key, child] of Object.entries(node))
    if (key !== 'carousel_media') findPosts(child, found)

  return found
}

const area = (source: { width: number; height: number }) =>
  source.width * source.height

/** The largest source; the first one wins a tie. */
const largest = <T extends ImageCandidate | VideoVersion>(
  sources: T[] | null | undefined
): T | undefined =>
  sources?.reduce<T | undefined>(
    (best, source) => (!best || area(source) > area(best) ? source : best),
    undefined
  )

const sourceOf = (
  item: MediaItem
): { type: ThreadsMediaType; url: string } | undefined => {
  switch (item.media_type) {
    case ThreadsMediaCode.Image: {
      const image = largest(item.image_versions2?.candidates)
      return image && { type: ThreadsMediaType.Image, url: image.url }
    }

    case ThreadsMediaCode.Video: {
      const video = largest(item.video_versions)
      return video && { type: ThreadsMediaType.Video, url: video.url }
    }

    default:
      return undefined
  }
}

/**
 * A repost shows a copy of the original's thumbnail. Its media are those of
 * the original post, which is parsed on its own.
 */
const isRepost = (post: Post) =>
  Boolean(post.text_post_app_info?.share_info?.reposted_post)

/** In display order; a broken carousel item stays as a gap to keep indexes. */
const mediaItemsOf = (container: MediaContainer): (MediaItem | undefined)[] =>
  container.media_type === ThreadsMediaCode.Carousel
    ? (container.carousel_media ?? []).map(asMediaItem)
    : [container]

/**
 * A text post has no media of its own, but it can show the media of a post
 * it links (e.g. an Instagram reel) inline, as if they were its own.
 */
const linkedInlineMediaOf = (post: Post): MediaContainer | undefined =>
  post.media_type === ThreadsMediaCode.Text
    ? asMediaContainer(post.text_post_app_info?.linked_inline_media)
    : undefined

const mediaSourceOf = (post: Post): MediaContainer | undefined =>
  isRepost(post) ? undefined : (linkedInlineMediaOf(post) ?? post)

const parseMedias = (post: Post): ThreadsMedia[] => {
  const container = mediaSourceOf(post)
  if (!container) return []

  return mediaItemsOf(container).flatMap((item, index) => {
    const source = item && sourceOf(item)
    if (!source) return []

    return ThreadsMedia.create({
      ...source,
      index,
      ...(item.accessibility_caption
        ? { altText: item.accessibility_caption }
        : {}),
    })
  })
}

export const parseThreadsPost = (post: Post): ThreadsPost =>
  ThreadsPost.create({
    id: post.pk,
    shortcode: post.code,
    createdAt: new Date(post.taken_at * 1000),
    content: post.caption?.text ?? '',
    author: ThreadsAuthor.create({
      userId: post.user.pk,
      username: post.user.username,
      displayName: post.user.full_name ?? '',
    }),
    medias: parseMedias(post),
  })

/**
 * Parse every post in a Threads payload, once per shortcode, in the order
 * each shortcode first appears. A payload can hold several copies of a post,
 * some without media (e.g. nested in another post): the first copy with
 * media wins, otherwise the first copy.
 */
export const parseThreadsPosts = (data: unknown): ThreadsPost[] => {
  const byShortcode = new Map<string, ThreadsPost>()

  for (const post of findPosts(data).map(parseThreadsPost)) {
    const kept = byShortcode.get(post.shortcode)
    if (!kept || (!kept.hasMedia && post.hasMedia))
      byShortcode.set(post.shortcode, post)
  }

  return [...byShortcode.values()]
}
