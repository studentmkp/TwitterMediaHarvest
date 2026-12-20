/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { TweetMedia } from '#domain/valueObjects/tweetMedia'

type MediaCollection = { images: TweetMedia[]; videos: TweetMedia[] }

export const makeEmptyMediaCollection = (): MediaCollection => ({
  images: [],
  videos: [],
})

export const parseMedias = (medias: XApi.Media[]): MediaCollection => {
  let imageIndex = 0
  let videoIndex = 0

  const increaseImageIdx = () => (imageIndex += 1)
  const increaseVideoIndex = () => (videoIndex += 1)

  return medias.reduce<MediaCollection>((mediaCollection, media) => {
    const imageAvailable = !(
      media.ext_media_availability &&
      typeof media.ext_media_availability.status === 'string' &&
      media.ext_media_availability.status === 'Unavailable'
    )

    mediaCollection.images.push(
      new TweetMedia({
        index: imageIndex,
        type: media.type === 'photo' ? 'photo' : 'thumbnail',
        url: media.media_url_https,
        available: imageAvailable,
        ...altTextProp(media),
      })
    )
    increaseImageIdx()

    if (isVideoMedia(media)) {
      const videoVariants = parseVideoVariants(media)
      if (videoVariants) {
        const videoAvailable = !(
          media.ext_media_availability &&
          typeof media.ext_media_availability.status === 'string' &&
          media.ext_media_availability.status === 'Unavailable'
        )

        mediaCollection.videos.push(
          new TweetMedia({
            index: videoIndex,
            type: 'video',
            url: videoVariants.url,
            available: videoAvailable,
            ...altTextProp(media),
            ...(videoVariants.hlsUrl ? { hlsUrl: videoVariants.hlsUrl } : {}),
            ...(videoVariants.mp4Bitrate !== undefined
              ? { mp4Bitrate: videoVariants.mp4Bitrate }
              : {}),
          })
        )
        increaseVideoIndex()
      }
    }

    return mediaCollection
  }, makeEmptyMediaCollection())
}

// Spread only when present so props stay unchanged for media without alt text
const altTextProp = (media: XApi.Media) =>
  media.ext_alt_text ? { altText: media.ext_alt_text } : {}

type ParsedVideoVariants = {
  url: string
  hlsUrl?: string
  mp4Bitrate?: number
}

const parseVideoVariants = (
  media: XApi.VideoMedia
): ParsedVideoVariants | undefined => {
  const variants = media.video_info?.variants ?? []
  const mp4Variants = variants.filter(isMp4)
  const hlsVariant = variants.find(isHls)

  if (mp4Variants.length > 0) {
    const bestMp4 = mp4Variants.reduce((prevVariant, currVariant) =>
      (currVariant.bitrate ?? 0) >= (prevVariant.bitrate ?? 0)
        ? currVariant
        : prevVariant
    )
    return {
      url: bestMp4.url,
      ...(hlsVariant ? { hlsUrl: hlsVariant.url } : {}),
      ...(bestMp4.bitrate > 0 ? { mp4Bitrate: bestMp4.bitrate } : {}),
    }
  }

  if (hlsVariant) {
    return {
      url: hlsVariant.url,
      hlsUrl: hlsVariant.url,
    }
  }

  return undefined
}

const isVideoMedia = (media: XApi.Media): media is XApi.VideoMedia =>
  media.type === 'animated_gif' || media.type === 'video'

const isMp4 = (variant: XApi.VideoVariant): variant is XApi.Mp4Variant =>
  variant.content_type === 'video/mp4'

const isHls = (variant: XApi.VideoVariant): variant is XApi.MpegUrlVariant =>
  variant.content_type === 'application/x-mpegURL'
