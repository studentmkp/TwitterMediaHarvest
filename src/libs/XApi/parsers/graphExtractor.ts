/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { Tweet } from '#domain/valueObjects/tweet'
import { TweetUser } from '#domain/valueObjects/tweetUser'
import { parseMedias } from './tweetMedia'
import { retrieveTweetsFromDeviceFollow } from './v1/tweet'
import { parseMediaGridTweet } from './v2/tweet'

const MAX_DEPTH = 32

const enum ExtractedTweetQuality {
  MediaGrid = 1,
  Full = 2,
}

type ExtractedEntry = {
  tweet: Tweet
  quality: ExtractedTweetQuality
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const getNestedRecord = (
  obj: Record<string, unknown>,
  ...keys: string[]
): Record<string, unknown> | undefined => {
  let current: unknown = obj
  for (const key of keys) {
    if (!isRecord(current)) return undefined
    current = current[key]
  }
  return isRecord(current) ? current : undefined
}

const extractArticleImageUrl = (item: unknown): string | undefined => {
  if (!isRecord(item)) return undefined
  const mediaInfo = isRecord(item.media_info) ? item.media_info : undefined
  if (
    mediaInfo &&
    typeof mediaInfo.original_img_url === 'string' &&
    mediaInfo.original_img_url.length > 0
  ) {
    return mediaInfo.original_img_url
  }
  if (
    typeof item.media_url_https === 'string' &&
    item.media_url_https.length > 0
  ) {
    return item.media_url_https
  }
  return undefined
}

export const extractArticleMedia = (
  node: Record<string, unknown>
): XApi.ImageMedia[] => {
  const articleResult =
    getNestedRecord(node, 'article', 'article_results', 'result') ??
    getNestedRecord(node, 'article_results', 'result')

  if (!articleResult) return []

  const urls: string[] = []
  const seen = new Set<string>()
  const pushUrl = (url: string | undefined) => {
    if (url && !seen.has(url)) {
      seen.add(url)
      urls.push(url)
    }
  }

  pushUrl(extractArticleImageUrl(articleResult.cover_media))

  const mediaEntities = articleResult.media_entities
  if (Array.isArray(mediaEntities)) {
    for (const item of mediaEntities) {
      pushUrl(extractArticleImageUrl(item))
    }
  } else if (isRecord(mediaEntities)) {
    for (const item of Object.values(mediaEntities)) {
      pushUrl(extractArticleImageUrl(item))
    }
  }

  return urls.map(url => ({
    type: 'photo',
    media_url_https: url,
  }))
}

const combineUniqueMedias = (
  baseMedias: XApi.Media[],
  extraMedias: XApi.Media[]
): XApi.Media[] => {
  if (extraMedias.length === 0) return baseMedias

  const seenUrls = new Set<string>()
  for (const media of baseMedias) {
    if (typeof media?.media_url_https === 'string') {
      seenUrls.add(media.media_url_https)
    }
  }

  const combined = [...baseMedias]
  for (const media of extraMedias) {
    if (
      typeof media?.media_url_https === 'string' &&
      seenUrls.has(media.media_url_https)
    ) {
      continue
    }
    if (typeof media?.media_url_https === 'string') {
      seenUrls.add(media.media_url_https)
    }
    combined.push(media)
  }

  return combined
}

const extractHashtagTexts = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (item): item is { text: string } =>
        isRecord(item) && typeof item.text === 'string'
    )
    .map(item => item.text)
}

const tryParseV2FullTweet = (
  node: Record<string, unknown>,
  requireMedia: boolean
): ExtractedEntry | undefined => {
  if (node.__typename !== undefined && node.__typename !== 'Tweet') {
    return undefined
  }
  if (typeof node.rest_id !== 'string' || node.rest_id.length === 0) {
    return undefined
  }

  const details = isRecord(node.details) ? node.details : undefined
  if (
    !details ||
    typeof details.created_at_ms !== 'number' ||
    typeof details.full_text !== 'string'
  ) {
    return undefined
  }

  const user = getNestedRecord(node, 'core', 'user_results', 'result')
  if (!user || typeof user.rest_id !== 'string') return undefined

  const userCore = isRecord(user.core) ? user.core : undefined
  const userPrivacy = isRecord(user.privacy) ? user.privacy : undefined
  if (
    !userCore ||
    typeof userCore.name !== 'string' ||
    typeof userCore.screen_name !== 'string' ||
    !userPrivacy ||
    typeof userPrivacy.protected !== 'boolean'
  ) {
    return undefined
  }

  const rawMedias = Array.isArray(node.media_entities2)
    ? (node.media_entities2 as XApi.Media[])
    : []
  const articleMedias = extractArticleMedia(node)
  const medias = combineUniqueMedias(rawMedias, articleMedias)

  if (requireMedia && medias.length === 0) return undefined

  const mediaCollection = parseMedias(medias)

  return {
    quality: ExtractedTweetQuality.Full,
    tweet: new Tweet({
      id: node.rest_id,
      createdAt: new Date(details.created_at_ms),
      content: details.full_text,
      images: mediaCollection.images,
      videos: mediaCollection.videos,
      user: new TweetUser({
        displayName: userCore.name,
        screenName: userCore.screen_name,
        isProtected: userPrivacy.protected,
        userId: user.rest_id,
      }),
      hashtags: extractHashtagTexts(details.hashtag_entities),
    }),
  }
}

const isPhotoMediaItem = (item: unknown): item is XApi.ImageMedia =>
  isRecord(item) &&
  item.type === 'photo' &&
  typeof item.media_url_https === 'string' &&
  item.media_url_https.length > 0

const tryParseV2MediaGridTweet = (
  node: Record<string, unknown>
): ExtractedEntry | undefined => {
  if (node.__typename !== 'Tweet') return undefined
  if (typeof node.rest_id !== 'string' || node.rest_id.length === 0) {
    return undefined
  }

  const details = isRecord(node.details) ? node.details : undefined
  if (!details || typeof details.full_text !== 'string') return undefined

  const user = getNestedRecord(node, 'core', 'user_results', 'result')
  if (!user || user.__typename !== 'User' || typeof user.rest_id !== 'string') {
    return undefined
  }

  const userCore = isRecord(user.core) ? user.core : undefined
  if (
    !userCore ||
    typeof userCore.name !== 'string' ||
    typeof userCore.screen_name !== 'string'
  ) {
    return undefined
  }

  if (
    !Array.isArray(node.media_entities2) ||
    node.media_entities2.length === 0 ||
    !node.media_entities2.every(isPhotoMediaItem)
  ) {
    return undefined
  }

  return {
    quality: ExtractedTweetQuality.MediaGrid,
    tweet: parseMediaGridTweet(node as unknown as XApi.V2.MediaGridTweet),
  }
}

const tryParseV1FullTweet = (
  node: Record<string, unknown>,
  requireMedia: boolean
): ExtractedEntry | undefined => {
  if (node.__typename !== undefined && node.__typename !== 'Tweet') {
    return undefined
  }

  const legacy = isRecord(node.legacy) ? node.legacy : undefined
  if (!legacy) return undefined

  const user = getNestedRecord(node, 'core', 'user_results', 'result')
  if (!user) return undefined

  const userCore = isRecord(user.core) ? user.core : undefined
  const userLegacy = isRecord(user.legacy) ? user.legacy : undefined

  const hasUserCore =
    userCore !== undefined &&
    typeof userCore.name === 'string' &&
    typeof userCore.screen_name === 'string'
  const hasUserLegacy =
    userLegacy !== undefined &&
    (typeof userLegacy.screen_name === 'string' ||
      typeof userLegacy.name === 'string')

  if (!hasUserCore && !hasUserLegacy) return undefined

  const extendedEntities = isRecord(legacy.extended_entities)
    ? legacy.extended_entities
    : undefined
  const entities = isRecord(legacy.entities) ? legacy.entities : undefined

  const rawMedias = Array.isArray(extendedEntities?.media)
    ? (extendedEntities.media as XApi.Media[])
    : Array.isArray(entities?.media)
      ? (entities.media as XApi.Media[])
      : []

  const articleMedias = extractArticleMedia(node)
  const medias = combineUniqueMedias(rawMedias, articleMedias)

  if (requireMedia && medias.length === 0) return undefined

  const mediaCollection = parseMedias(medias)
  const userPrivacy = isRecord(user.privacy) ? user.privacy : undefined

  const tweetUser = hasUserCore
    ? new TweetUser({
        displayName: userCore.name as string,
        screenName: userCore.screen_name as string,
        isProtected: Boolean(userPrivacy?.protected),
        userId: typeof user.rest_id === 'string' ? user.rest_id : '',
      })
    : new TweetUser({
        displayName:
          typeof userLegacy?.name === 'string' ? userLegacy.name : '',
        screenName:
          typeof userLegacy?.screen_name === 'string'
            ? userLegacy.screen_name
            : '',
        isProtected: Boolean(userLegacy?.protected),
        userId: typeof user.rest_id === 'string' ? user.rest_id : '',
      })

  const id =
    typeof legacy.id_str === 'string'
      ? legacy.id_str
      : typeof node.rest_id === 'string'
        ? node.rest_id
        : ''

  return {
    quality: ExtractedTweetQuality.Full,
    tweet: new Tweet({
      id,
      createdAt: new Date(legacy.created_at as string),
      content: typeof legacy.full_text === 'string' ? legacy.full_text : '',
      images: mediaCollection.images,
      videos: mediaCollection.videos,
      user: tweetUser,
      hashtags: extractHashtagTexts(entities?.hashtags),
    }),
  }
}

const isDeviceFollowRoot = (
  node: Record<string, unknown>
): node is Record<string, unknown> & XApi.NotificationDeviceFollowBody => {
  const globalObjects = isRecord(node.globalObjects)
    ? node.globalObjects
    : undefined
  return (
    globalObjects !== undefined &&
    isRecord(globalObjects.tweets) &&
    isRecord(globalObjects.users)
  )
}

const extractTweetsFromGraph = (
  root: unknown,
  requireMedia: boolean
): Tweet[] => {
  const visited = new WeakSet<object>()
  const byId = new Map<string, ExtractedEntry>()
  const anonymousEntries: ExtractedEntry[] = []

  const record = (entry: ExtractedEntry) => {
    const id = entry.tweet.id
    if (!id) {
      anonymousEntries.push(entry)
      return
    }

    const existing = byId.get(id)
    if (
      !existing ||
      entry.quality > existing.quality ||
      (entry.quality === existing.quality &&
        entry.tweet.medias.length > existing.tweet.medias.length)
    ) {
      byId.set(id, entry)
    }
  }

  const walk = (node: unknown, depth: number) => {
    if (depth > MAX_DEPTH || node === null || typeof node !== 'object') return
    if (visited.has(node)) return
    visited.add(node)

    if (Array.isArray(node)) {
      for (const item of node) {
        if (item !== null && typeof item === 'object') {
          walk(item, depth + 1)
        }
      }
      return
    }

    const obj = node as Record<string, unknown>

    if (isDeviceFollowRoot(obj)) {
      for (const tweet of retrieveTweetsFromDeviceFollow(obj)) {
        record({ tweet, quality: ExtractedTweetQuality.Full })
      }
    }

    const parsed =
      tryParseV2FullTweet(obj, requireMedia) ??
      (requireMedia ? tryParseV2MediaGridTweet(obj) : undefined) ??
      tryParseV1FullTweet(obj, requireMedia)

    if (parsed) {
      record(parsed)
    }

    for (const value of Object.values(obj)) {
      if (value !== null && typeof value === 'object') {
        walk(value, depth + 1)
      }
    }
  }

  walk(root, 0)

  return [
    ...Array.from(byId.values(), entry => entry.tweet),
    ...anonymousEntries.map(entry => entry.tweet),
  ]
}

export const extractMediaTweetsFromGraph = (root: unknown): Tweet[] =>
  extractTweetsFromGraph(root, true)

export const extractTweetByIdFromGraph = (
  root: unknown,
  tweetId: string
): Tweet | undefined =>
  extractTweetsFromGraph(root, false).find(tweet => tweet.id === tweetId)
