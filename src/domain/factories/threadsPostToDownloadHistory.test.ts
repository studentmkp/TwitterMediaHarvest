/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { DownloadHistoryTweetUser } from '#domain/valueObjects/downloadHistoryTweetUser'
import { ThreadsAuthor } from '#domain/valueObjects/threadsAuthor'
import {
  ThreadsMedia,
  ThreadsMediaType,
} from '#domain/valueObjects/threadsMedia'
import { ThreadsPost } from '#domain/valueObjects/threadsPost'
import { threadsPostToDownloadHistory } from './threadsPostToDownloadHistory'

const image = (index: number) =>
  ThreadsMedia.create({
    type: ThreadsMediaType.Image,
    index,
    url: `https://cdn.example/v/image-${index}.webp`,
  })

const video = (index: number) =>
  ThreadsMedia.create({
    type: ThreadsMediaType.Video,
    index,
    url: `https://cdn.example/o1/video-${index}.mp4`,
  })

const createdAt = new Date(1793988374 * 1000)

const makePost = (medias: ThreadsMedia[]) =>
  ThreadsPost.create({
    id: '4024588638696309702',
    shortcode: 'DfaNgswkQPG',
    createdAt,
    content: '',
    author: ThreadsAuthor.create({
      userId: '63055343223',
      username: 'zuck',
      displayName: 'Mark Zuckerberg',
    }),
    medias,
  })

describe('threadsPostToDownloadHistory', () => {
  beforeAll(() => jest.useFakeTimers({ now: new Date(2026, 11, 1) }))
  afterAll(() => jest.useRealTimers())

  it('records the post as a threads history', () => {
    const history = threadsPostToDownloadHistory(makePost([image(0)]))

    expect(history.id.value).toBe('threads:DfaNgswkQPG')
    expect(history.mapBy((_, props) => props)).toEqual({
      platform: 'threads',
      mediaType: 'image',
      hashtags: [],
      thumbnail: 'https://cdn.example/v/image-0.webp',
      tweetTime: createdAt,
      downloadTime: new Date(2026, 11, 1),
      tweetUser: new DownloadHistoryTweetUser({
        userId: '63055343223',
        screenName: 'zuck',
        displayName: 'Mark Zuckerberg',
      }),
    })
  })

  it.each([
    { name: 'images', medias: [image(0), image(1)], expected: 'image' },
    { name: 'videos', medias: [video(0), video(1)], expected: 'video' },
    {
      name: 'images and videos',
      medias: [video(0), image(1)],
      expected: 'mixed',
    },
  ])('tells the media type of a post with $name', ({ medias, expected }) => {
    const history = threadsPostToDownloadHistory(makePost(medias))

    expect(history.mapBy((_, props) => props.mediaType)).toBe(expected)
  })

  it.each([
    {
      name: 'the first image',
      medias: [video(0), image(1), image(2)],
      expected: 'https://cdn.example/v/image-1.webp',
    },
    { name: 'nothing without images', medias: [video(0)], expected: undefined },
  ])('uses $name as the thumbnail', ({ medias, expected }) => {
    const history = threadsPostToDownloadHistory(makePost(medias))

    expect(history.mapBy((_, props) => props.thumbnail)).toBe(expected)
  })
})
