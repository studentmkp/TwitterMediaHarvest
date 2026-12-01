/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { ThreadsMediaType } from '#domain/valueObjects/threadsMedia'
import { parseThreadsPosts } from './post'
import fs from 'node:fs'
import path from 'node:path'

const readTestData = (shortcode: string): unknown =>
  JSON.parse(
    fs
      .readFileSync(
        path.resolve(__dirname, 'test-data', `post-${shortcode}.json`)
      )
      .toString()
  )

const CDN_IMAGE = 'https://scontent-tpe1-1.cdninstagram.com/v/t51.82787-15/'

describe('parseThreadsPosts', () => {
  it.each([
    {
      name: 'single image post',
      shortcode: 'DgIVbi0JQPd',
      expected: {
        id: '4037571317722317789',
        createdAt: new Date(1795536030 * 1000),
        author: { userId: '63082166531', username: 'threads' },
        medias: [
          {
            index: 0,
            type: ThreadsMediaType.Image,
            url: 'https://scontent-tpe5-1.cdninstagram.com/v/t51.82787-15/930679142_17999593377102532_4421480358532265263_n.jpg',
          },
        ],
      },
    },
    {
      name: 'single video post',
      shortcode: 'DeZtrvAEfEr',
      expected: {
        id: '4006434261020307755',
        createdAt: new Date(1791824229 * 1000),
        author: { userId: '63055343223', username: 'zuck' },
        medias: [
          {
            index: 0,
            type: ThreadsMediaType.Video,
            url: 'https://scontent-tpe1-1.cdninstagram.com/o1/v/t16/f2/m266/AQN0M76y0MR8vKyzYvJbOI2_dMUdFBAlNVtwuwk9vcy-nvcA3vWAaRwMNaD8HCQQrsF7OOf7YqrhulCBj4WOn5zILgHYGulxW9w.mp4',
          },
        ],
      },
    },
    {
      name: 'carousel with images and a video',
      shortcode: 'DfaNgswkQPG',
      expected: {
        id: '4024588638696309702',
        createdAt: new Date(1793988374 * 1000),
        author: { userId: '63055343223', username: 'zuck' },
        medias: [
          {
            index: 0,
            type: ThreadsMediaType.Image,
            url:
              CDN_IMAGE +
              '885671063_17996255874103224_4387771183586852277_n.webp',
          },
          {
            index: 1,
            type: ThreadsMediaType.Image,
            url:
              CDN_IMAGE +
              '892323556_17996255865103224_2046473187771648446_n.webp',
          },
          {
            index: 2,
            type: ThreadsMediaType.Video,
            url: 'https://scontent-tpe5-1.cdninstagram.com/o1/v/t16/f2/m84/AQNSqsRJ_lsT8oJHCaTlZHIaksG19beD-59EBfSVWMK9vHYgnqkikjqiwzuM-MA7rlgdKqq9JjAD2uU0OAY6pu-HmjoSllcdJGT9b70.mp4',
          },
        ],
      },
    },
  ])('parses the $name', ({ shortcode, expected }) => {
    const posts = parseThreadsPosts(readTestData(shortcode))
    const post = posts.find(post => post.shortcode === shortcode)

    expect(post).toBeDefined()
    expect(post!.id).toBe(expected.id)
    expect(post!.mapBy(props => props.createdAt)).toEqual(expected.createdAt)
    expect(post!.author.mapBy(props => props)).toMatchObject(expected.author)
    expect(post!.medias.map(media => media.mapBy(props => props))).toEqual(
      expected.medias.map(media => expect.objectContaining(media))
    )
  })

  it('does not take carousel items as posts', () => {
    const posts = parseThreadsPosts(readTestData('DfaNgswkQPG'))

    expect(posts.map(post => post.shortcode)).not.toContain('DfaNaPTxfS5')
  })
})

const makeImage = (width: number, height: number, url: string) => ({
  width,
  height,
  url,
})

const makePost = (overrides: Record<string, unknown> = {}) => ({
  pk: '1',
  code: 'CODE',
  taken_at: 1700000000,
  media_type: 1,
  user: { pk: '2', username: 'someone', full_name: 'Some One' },
  caption: { text: 'hello' },
  image_versions2: {
    candidates: [makeImage(640, 640, 'https://cdn.example/a.jpg')],
  },
  video_versions: null,
  carousel_media: null,
  ...overrides,
})

describe('parseThreadsPosts with crafted data', () => {
  it.each([
    {
      name: 'largest image candidate wins',
      post: makePost({
        image_versions2: {
          candidates: [
            makeImage(320, 320, 'https://cdn.example/small.jpg'),
            makeImage(1440, 1800, 'https://cdn.example/large.jpg'),
            makeImage(640, 800, 'https://cdn.example/medium.jpg'),
          ],
        },
      }),
      expectedUrls: ['https://cdn.example/large.jpg'],
    },
    {
      name: 'highest resolution video wins',
      post: makePost({
        media_type: 2,
        video_versions: [
          {
            type: 101,
            width: 480,
            height: 270,
            url: 'https://cdn.example/low.mp4',
          },
          {
            type: 102,
            width: 1920,
            height: 1080,
            url: 'https://cdn.example/high.mp4',
          },
        ],
      }),
      expectedUrls: ['https://cdn.example/high.mp4'],
    },
    {
      name: 'first video wins a tie',
      post: makePost({
        media_type: 2,
        video_versions: [
          {
            type: 101,
            width: 720,
            height: 900,
            url: 'https://cdn.example/first.mp4',
          },
          {
            type: 102,
            width: 720,
            height: 900,
            url: 'https://cdn.example/second.mp4',
          },
        ],
      }),
      expectedUrls: ['https://cdn.example/first.mp4'],
    },
    {
      name: 'text post has no media',
      post: makePost({ media_type: 19, image_versions2: { candidates: [] } }),
      expectedUrls: [],
    },
    {
      name: 'video without versions has no media',
      post: makePost({ media_type: 2, video_versions: [] }),
      expectedUrls: [],
    },
  ])('$name', ({ post, expectedUrls }) => {
    const [parsed] = parseThreadsPosts(post)

    expect(
      parsed!.medias.map(media => media.mapBy(props => props.url))
    ).toEqual(expectedUrls)
  })

  it.each([
    {
      name: 'post in a list of edges',
      data: { posts: { edges: [{ node: makePost({ code: 'A' }) }] } },
      expected: ['A'],
    },
    {
      name: 'same post twice',
      data: [makePost({ code: 'A' }), { nested: makePost({ code: 'A' }) }],
      expected: ['A'],
    },
    {
      name: 'post without a user',
      data: [makePost({ user: null })],
      expected: [],
    },
    {
      name: 'quoted post inside a post',
      data: makePost({
        code: 'A',
        text_post_app_info: {
          share_info: { quoted_post: makePost({ code: 'B' }) },
        },
      }),
      expected: ['A', 'B'],
    },
    { name: 'not an object', data: 'post', expected: [] },
  ])('finds posts in $name', ({ data, expected }) => {
    expect(parseThreadsPosts(data).map(post => post.shortcode)).toEqual(
      expected
    )
  })

  it.each([
    { name: 'caption text', caption: { text: 'hello' }, expected: 'hello' },
    { name: 'no caption', caption: null, expected: '' },
  ])('reads $name as content', ({ caption, expected }) => {
    const [parsed] = parseThreadsPosts(makePost({ caption }))
    expect(parsed!.mapBy(props => props.content)).toBe(expected)
  })

  it('keeps the alt text of a media', () => {
    const [parsed] = parseThreadsPosts(
      makePost({ accessibility_caption: 'A cat' })
    )
    expect(parsed!.medias[0]!.mapBy(props => props.altText)).toBe('A cat')
  })
})
