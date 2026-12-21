/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { Tweet } from '#domain/valueObjects/tweet'
import type { TweetInfo } from '#domain/valueObjects/tweetInfo'
import { TweetMedia } from '#domain/valueObjects/tweetMedia'
import { TweetUser } from '#domain/valueObjects/tweetUser'
import { extractHashtags } from '#libs/XApi/parsers/hashtag'
import { createdAtFromTweetId } from '#libs/XApi/parsers/snowflake'

export type DomFallbackImageInput = {
  url: string
  altText?: string
}

export type DomFallbackTweetInput = {
  images: DomFallbackImageInput[]
  displayName?: string
  content?: string
  createdAt?: number
  hasVideo?: boolean
}

export const domFallbackToTweet = (
  tweetInfo: TweetInfo,
  fallback: DomFallbackTweetInput
): Tweet => {
  const content = fallback.content ?? ''
  const createdAt =
    fallback.createdAt !== undefined
      ? new Date(fallback.createdAt)
      : createdAtFromTweetId(tweetInfo.tweetId)

  const user = TweetUser.create({
    screenName: tweetInfo.screenName,
    displayName: fallback.displayName || tweetInfo.screenName,
    userId: '',
    isProtected: false,
  })

  const images = fallback.images.map((img, index) =>
    TweetMedia.create({
      index,
      type: 'photo',
      url: img.url,
      available: true,
      ...(img.altText ? { altText: img.altText } : {}),
    })
  )

  return Tweet.create({
    id: tweetInfo.tweetId,
    createdAt,
    content,
    hashtags: extractHashtags(content),
    user,
    images,
    videos: [],
  })
}
