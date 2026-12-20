/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { ValueObject } from './base'
import type { Tweet } from './tweet'
import type { TweetMedia } from './tweetMedia'

export type MediaMetadataProps = {
  creator: string
  sourceUrl: string
  description: string
  altText?: string
  hashtags: string[]
  createdAt: Date
}

export class MediaMetadata extends ValueObject<MediaMetadataProps> {
  get creator(): string {
    return this.props.creator
  }

  get sourceUrl(): string {
    return this.props.sourceUrl
  }

  get description(): string {
    return this.props.description
  }

  get altText(): string | undefined {
    return this.props.altText
  }

  get hashtags(): string[] {
    return this.props.hashtags
  }

  get createdAt(): Date {
    return this.props.createdAt
  }

  static create(props: MediaMetadataProps): MediaMetadata {
    return new MediaMetadata(props)
  }

  static fromTweetAndMedia(tweet: Tweet, media: TweetMedia): MediaMetadata {
    const { id, content, hashtags, createdAt } = tweet.mapBy(props => ({
      id: props.id,
      content: props.content,
      hashtags: props.hashtags,
      createdAt: props.createdAt,
    }))
    const { displayName, screenName } = tweet.user.mapBy(props => ({
      displayName: props.displayName,
      screenName: props.screenName,
    }))
    const altText = media.mapBy(props => props.altText)

    const trimmedDisplayName = displayName.trim()
    const creator = trimmedDisplayName
      ? `${trimmedDisplayName} (@${screenName})`
      : `@${screenName}`

    const sourceUrl = `https://x.com/${screenName}/status/${id}`

    const trimmedContent = content.trim()
    const trimmedAlt = altText?.trim()
    const description =
      trimmedContent && trimmedAlt
        ? `${trimmedContent}\n\n[Alt Text]\n${trimmedAlt}`
        : trimmedContent || trimmedAlt || ''

    const uniqueHashtags = Array.from(
      new Set(
        hashtags
          .map(tag => tag.replace(/^#/, '').trim())
          .filter(tag => tag.length > 0)
      )
    )

    return new MediaMetadata({
      creator,
      sourceUrl,
      description,
      ...(trimmedAlt ? { altText: trimmedAlt } : {}),
      hashtags: uniqueHashtags,
      createdAt,
    })
  }
}
