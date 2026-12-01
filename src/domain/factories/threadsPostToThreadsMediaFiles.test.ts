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
import Platform from '#enums/platform'
import { threadsPostToThreadsMediaFiles } from './threadsPostToThreadsMediaFiles'

describe('threadsPostToThreadsMediaFiles', () => {
  const author = ThreadsAuthor.create({
    userId: '63055343223',
    username: 'zuck',
    displayName: 'Mark Zuckerberg',
  })
  const createdAt = new Date(1793988374 * 1000)
  const post = ThreadsPost.create({
    id: '4024588638696309702',
    shortcode: 'DfaNgswkQPG',
    createdAt,
    content: '',
    author,
    medias: [
      ThreadsMedia.create({
        type: ThreadsMediaType.Image,
        index: 0,
        url: 'https://cdn.example/v/885671063_n.webp?stp=dst&_nc_sid=1',
      }),
      ThreadsMedia.create({
        type: ThreadsMediaType.Video,
        index: 1,
        url: 'https://cdn.example/o1/AQNSqs.mp4?efg=abc',
      }),
    ],
  })

  const files = threadsPostToThreadsMediaFiles(post)

  it('makes one file per media', () => {
    expect(files).toHaveLength(2)
  })

  it.each([
    {
      name: 'image',
      index: 0,
      expected: {
        hash: '885671063_n',
        ext: '.webp',
        serial: 1,
        source: 'https://cdn.example/v/885671063_n.webp?stp=dst&_nc_sid=1',
        type: ThreadsMediaType.Image,
      },
    },
    {
      name: 'video',
      index: 1,
      expected: {
        hash: 'AQNSqs',
        ext: '.mp4',
        serial: 2,
        source: 'https://cdn.example/o1/AQNSqs.mp4?efg=abc',
        type: ThreadsMediaType.Video,
      },
    },
  ])('maps the $name media', ({ index, expected }) => {
    const file = files[index]!
    expect(file.mapBy(props => props)).toMatchObject(expected)
    expect(file.hash).toBe(expected.hash)
    expect(file.ext).toBe(expected.ext)
    expect(file.serial).toBe(expected.serial)
  })

  it.each([
    { name: 'account', key: 'account', expected: 'zuck' },
    { name: 'accountId', key: 'accountId', expected: '63055343223' },
    { name: 'postId', key: 'postId', expected: 'DfaNgswkQPG' },
    { name: 'platform', key: 'platform', expected: Platform.Threads },
  ] as const)('maps $name for filename tokens', ({ key, expected }) => {
    expect(files[0]![key]).toBe(expected)
  })

  it('keeps the post creation time', () => {
    expect(files[0]!.createdAt).toEqual(createdAt)
  })
})
