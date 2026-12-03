/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { ThreadsMediaType } from '#domain/valueObjects/threadsMedia'
import { ThreadsMediaCode } from '../types'
import { parseThreadsPosts } from './post'
import fs from 'node:fs'
import path from 'node:path'

const readFixture = (name: string): unknown =>
  JSON.parse(
    fs
      .readFileSync(path.resolve(__dirname, 'test-data', `${name}.json`))
      .toString()
  )

const readTestData = (shortcode: string): unknown =>
  readFixture(`post-${shortcode}`)

const CDN_IMAGE = 'https://scontent-tpe1-1.cdninstagram.com/v/t51.82787-15/'

describe('parseThreadsPosts', () => {
  it.each([
    {
      name: 'single image post',
      shortcode: 'DgIVbi0JQPd',
      fixture: 'post-DgIVbi0JQPd',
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
      fixture: 'post-DeZtrvAEfEr',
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
      fixture: 'post-DfaNgswkQPG',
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
    {
      name: 'single image post (logged out)',
      shortcode: 'DgIVbi0JQPd',
      fixture: 'post-DgIVbi0JQPd-logged-out',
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
      name: 'single video post (logged out)',
      shortcode: 'DeZtrvAEfEr',
      fixture: 'post-DeZtrvAEfEr-logged-out',
      expected: {
        id: '4006434261020307755',
        createdAt: new Date(1791824229 * 1000),
        author: { userId: '63055343223', username: 'zuck' },
        medias: [
          {
            index: 0,
            type: ThreadsMediaType.Video,
            // Logged out, Threads serves this video at 720p instead of 1080p.
            url: 'https://scontent-tpe5-1.cdninstagram.com/o1/v/t2/f2/m367/AQN7Na2HUAVHIXI4-dTbtc_J8JtI3AEY8DnI80rUyNNqC6g_EyJoiMi_Yct5A0Ebxn8epHvaoZruUh9ngcEZBV4dKX0wfh4Rd6kra5X0vA.mp4',
          },
        ],
      },
    },
    {
      // The video belongs to an Instagram reel the post links inline.
      name: 'text post with a linked inline video (logged out)',
      shortcode: 'DgdwyhhnxNf',
      fixture: 'post-DgdwyhhnxNf-logged-out',
      expected: {
        id: '4043602618652496735',
        createdAt: new Date(1796255017 * 1000),
        author: { userId: '70985292573', username: 'yoochamchii' },
        medias: [
          {
            index: 0,
            type: ThreadsMediaType.Video,
            url: 'https://scontent-lax3-1.cdninstagram.com/o1/v/t2/f2/m86/AQNz2n8_9h16mpH6zkyxuzgcBo4-jDSFiocxYknrXF9mlBJLrK3eqLSU6mFyeC6wB11yR6EBjmxzaSJEMYo9OHe-iQJ5TkSp0A0beKo.mp4',
          },
        ],
      },
    },
    {
      name: 'carousel with images and a video (logged out)',
      shortcode: 'DfaNgswkQPG',
      fixture: 'post-DfaNgswkQPG-logged-out',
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
  ])('parses the $name', ({ shortcode, fixture, expected }) => {
    const posts = parseThreadsPosts(readFixture(fixture))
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

type GraphqlFixture = {
  data: { searchResults: { edges: { node: unknown }[] } }
}

/** A post with media: its shortcode, author and the type of each media. */
const summarize = (data: unknown) =>
  parseThreadsPosts(data)
    .filter(post => post.hasMedia)
    .map(post => ({
      shortcode: post.shortcode,
      username: post.author.mapBy(props => props.username),
      types: post.medias.map(media => media.mapBy(props => props.type)),
    }))

describe('parseThreadsPosts with GraphQL responses', () => {
  it.each([
    {
      name: 'home feed',
      fixture: 'graphql-home-feed',
      expected: [
        {
          shortcode: 'DgZvjmYknMc',
          username: 'xiongxiongland',
          types: [ThreadsMediaType.Video],
        },
      ],
    },
    {
      name: 'search results',
      fixture: 'graphql-search',
      expected: [
        {
          shortcode: 'DgZytDKmKGj',
          username: 'viratshah',
          types: [
            ThreadsMediaType.Image,
            ThreadsMediaType.Image,
            ThreadsMediaType.Image,
          ],
        },
        {
          shortcode: 'DfPnU6XjVJL',
          username: 'nine_photolife',
          types: [ThreadsMediaType.Video],
        },
        {
          shortcode: 'DgZsrcEm9Ge',
          username: 'gabriel.baciu',
          types: [ThreadsMediaType.Image],
        },
      ],
    },
    {
      name: 'profile reposts',
      fixture: 'graphql-profile-reposts',
      expected: [
        {
          shortcode: 'CylrUVnrFbi',
          username: 'whatsapp',
          types: [ThreadsMediaType.Video],
        },
        {
          shortcode: 'CwP2yyiL15R',
          username: 'zuck',
          types: [ThreadsMediaType.Image],
        },
      ],
    },
  ])('finds the posts with media in the $name', ({ fixture, expected }) => {
    expect(summarize(readFixture(fixture))).toEqual(expected)
  })

  it.each([
    { name: 'video', repost: 'Cym3ahWLLS_', original: 'CylrUVnrFbi' },
    { name: 'image', repost: 'CwRC9pVvJrk', original: 'CwP2yyiL15R' },
  ])(
    'takes the media of a reposted $name from the original post',
    ({ repost, original }) => {
      const posts = parseThreadsPosts(readFixture('graphql-profile-reposts'))
      const find = (shortcode: string) =>
        posts.find(post => post.shortcode === shortcode)

      expect(find(repost)?.hasMedia).toBe(false)
      expect(find(original)?.hasMedia).toBe(true)
    }
  )

  it.each([
    {
      name: 'a post without a user',
      corrupt: (post: Record<string, unknown>) => {
        post.user = null
      },
    },
    {
      name: 'a post with a text timestamp',
      corrupt: (post: Record<string, unknown>) => {
        post.taken_at = 'yesterday'
      },
    },
  ])('skips only $name', ({ corrupt }) => {
    const data = readFixture('graphql-search') as GraphqlFixture
    const node = data.data.searchResults.edges[0]!.node as {
      thread: { thread_items: { post: Record<string, unknown> }[] }
    }
    corrupt(node.thread.thread_items[0]!.post)

    expect(summarize(data).map(post => post.shortcode)).toEqual([
      'DfPnU6XjVJL',
      'DgZsrcEm9Ge',
    ])
  })

  it.each([
    {
      name: 'without a media type',
      corrupt: (items: Record<string, unknown>[]) => {
        delete items[1]!.media_type
      },
    },
    {
      name: 'that is null',
      corrupt: (items: unknown[]) => {
        items[1] = null
      },
    },
  ])(
    'skips only a carousel item $name and keeps the rest of the post',
    ({ corrupt }) => {
      const data = readFixture('graphql-search') as GraphqlFixture
      const node = data.data.searchResults.edges[0]!.node as {
        thread: {
          thread_items: {
            post: { carousel_media: Record<string, unknown>[] }
          }[]
        }
      }
      corrupt(node.thread.thread_items[0]!.post.carousel_media)

      const carousel = parseThreadsPosts(data).find(
        post => post.shortcode === 'DgZytDKmKGj'
      )

      expect(
        carousel?.medias.map(media =>
          media.mapBy(({ index, type }) => ({ index, type }))
        )
      ).toEqual([
        { index: 0, type: ThreadsMediaType.Image },
        { index: 2, type: ThreadsMediaType.Image },
      ])
    }
  )

  it.each([
    { name: 'before', host: 0 },
    { name: 'after', host: 2 },
  ])(
    'keeps the full copy of a post when a copy without media comes $name it',
    ({ host }) => {
      const data = readFixture('graphql-search') as GraphqlFixture
      const postAt = (index: number) =>
        (
          data.data.searchResults.edges[index]!.node as {
            thread: {
              thread_items: { post: Record<string, unknown> }[]
            }
          }
        ).thread.thread_items[0]!.post
      // A copy of DfPnU6XjVJL without media, quoted by another post.
      postAt(host).text_post_app_info = {
        share_info: {
          quoted_post: {
            ...postAt(1),
            media_type: ThreadsMediaCode.Text,
            image_versions2: null,
            video_versions: null,
          },
        },
      }

      expect(summarize(data)).toEqual(summarize(readFixture('graphql-search')))
    }
  )

  it.each([
    { name: 'null', node: null },
    { name: 'a string', node: 'unavailable' },
    { name: 'an unknown shape', node: { thread: { items: 1 } } },
  ])('skips a result that is $name', ({ node }) => {
    const data = readFixture('graphql-search') as GraphqlFixture
    data.data.searchResults.edges[0]!.node = node

    expect(summarize(data).map(post => post.shortcode)).toEqual([
      'DfPnU6XjVJL',
      'DgZsrcEm9Ge',
    ])
  })
})

describe('parseThreadsPosts with logged-out GraphQL responses', () => {
  it.each([
    {
      name: 'profile',
      fixture: 'graphql-profile-logged-out',
      expected: [
        {
          shortcode: 'DfXrtSmEX0m',
          username: 'zuck',
          types: [ThreadsMediaType.Video],
        },
        {
          shortcode: 'DfNR0zhEdWv',
          username: 'zuck',
          types: [
            ThreadsMediaType.Image,
            ThreadsMediaType.Image,
            ThreadsMediaType.Image,
          ],
        },
        {
          shortcode: 'DeZtp-TkQHh',
          username: 'zuck',
          types: [ThreadsMediaType.Image],
        },
        {
          shortcode: 'DeZtrvAEfEr',
          username: 'zuck',
          types: [ThreadsMediaType.Video],
        },
      ],
    },
    {
      name: 'home feed',
      fixture: 'graphql-home-feed-logged-out',
      expected: [
        {
          shortcode: 'DgZRAWKmd5T',
          username: 'www91104',
          types: [ThreadsMediaType.Image],
        },
        {
          shortcode: 'DgYwfAgEg6j',
          username: 'dear1.10',
          types: [ThreadsMediaType.Image],
        },
        {
          shortcode: 'DgX9ppyH3-S',
          username: '_tyy.l',
          types: [
            ThreadsMediaType.Image,
            ThreadsMediaType.Image,
            ThreadsMediaType.Image,
          ],
        },
      ],
    },
  ])('finds the posts with media in the $name', ({ fixture, expected }) => {
    expect(summarize(readFixture(fixture))).toEqual(expected)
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

const WITHOUT_MEDIA = {
  media_type: ThreadsMediaCode.Text,
  image_versions2: null,
}

/** The media URLs of each post, by shortcode, in the order posts are found. */
const urlsByShortcode = (data: unknown) =>
  Object.fromEntries(
    parseThreadsPosts(data).map(post => [
      post.shortcode,
      post.medias.map(media => media.mapBy(props => props.url)),
    ])
  )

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
      post: makePost({
        media_type: ThreadsMediaCode.Text,
        image_versions2: { candidates: [] },
      }),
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
    {
      name: 'a repost takes none of its own media',
      data: makePost({
        code: 'REPOST',
        media_type: 1,
        image_versions2: {
          candidates: [makeImage(640, 640, 'https://cdn.example/copy.jpg')],
        },
        text_post_app_info: {
          share_info: {
            reposted_post: makePost({
              code: 'ORIGINAL',
              image_versions2: {
                candidates: [makeImage(640, 640, 'https://cdn.example/o.jpg')],
              },
            }),
          },
        },
      }),
      expected: { REPOST: [], ORIGINAL: ['https://cdn.example/o.jpg'] },
    },
    {
      name: 'a post takes none of the media of the post it quotes',
      data: makePost({
        code: 'QUOTING',
        image_versions2: {
          candidates: [makeImage(640, 640, 'https://cdn.example/own.jpg')],
        },
        text_post_app_info: {
          share_info: {
            quoted_post: makePost({
              code: 'QUOTED',
              image_versions2: {
                candidates: [makeImage(640, 640, 'https://cdn.example/q.jpg')],
              },
            }),
          },
        },
      }),
      expected: {
        QUOTING: ['https://cdn.example/own.jpg'],
        QUOTED: ['https://cdn.example/q.jpg'],
      },
    },
  ])('$name', ({ data, expected }) => {
    expect(urlsByShortcode(data)).toEqual(expected)
  })

  it.each([
    {
      name: 'a copy without media comes first',
      data: [
        makePost({ code: 'A', ...WITHOUT_MEDIA }),
        makePost({ code: 'B' }),
        { nested: makePost({ code: 'A' }) },
      ],
      expected: {
        A: ['https://cdn.example/a.jpg'],
        B: ['https://cdn.example/a.jpg'],
      },
    },
    {
      name: 'the full copy comes first',
      data: [
        makePost({ code: 'A' }),
        { nested: makePost({ code: 'A', ...WITHOUT_MEDIA }) },
      ],
      expected: { A: ['https://cdn.example/a.jpg'] },
    },
    {
      name: 'no copy has media',
      data: [
        makePost({ code: 'A', ...WITHOUT_MEDIA }),
        makePost({ code: 'A', ...WITHOUT_MEDIA }),
      ],
      expected: { A: [] },
    },
  ])('keeps the copy of a post with media when $name', ({ data, expected }) => {
    const urls = urlsByShortcode(data)

    expect(Object.keys(urls)).toEqual(Object.keys(expected))
    expect(urls).toEqual(expected)
  })

  it.each([
    {
      // e.g. a text post linking an Instagram reel (DgdwyhhnxNf)
      name: 'a text post takes the video it links inline',
      data: makePost({
        code: 'TEXT',
        ...WITHOUT_MEDIA,
        video_versions: null,
        text_post_app_info: {
          linked_inline_media: {
            media_type: 2,
            code: 'REEL',
            pk: '3',
            image_versions2: {
              candidates: [makeImage(720, 424, 'https://cdn.example/t.jpg')],
            },
            video_versions: [
              {
                type: 101,
                width: 1220,
                height: 718,
                url: 'https://cdn.example/r.mp4',
              },
            ],
            carousel_media: null,
          },
        },
      }),
      expected: { TEXT: ['https://cdn.example/r.mp4'] },
    },
    {
      name: 'a text post takes the carousel it links inline',
      data: makePost({
        code: 'TEXT',
        ...WITHOUT_MEDIA,
        text_post_app_info: {
          linked_inline_media: {
            media_type: ThreadsMediaCode.Carousel,
            carousel_media: [
              makePost({
                image_versions2: {
                  candidates: [
                    makeImage(640, 640, 'https://cdn.example/1.jpg'),
                  ],
                },
              }),
              makePost({
                image_versions2: {
                  candidates: [
                    makeImage(640, 640, 'https://cdn.example/2.jpg'),
                  ],
                },
              }),
            ],
          },
        },
      }),
      expected: {
        TEXT: ['https://cdn.example/1.jpg', 'https://cdn.example/2.jpg'],
      },
    },
    {
      name: 'a post with media of its own ignores linked inline media',
      data: makePost({
        code: 'OWN',
        text_post_app_info: {
          linked_inline_media: {
            media_type: 2,
            video_versions: [
              { width: 640, height: 360, url: 'https://cdn.example/r.mp4' },
            ],
          },
        },
      }),
      expected: { OWN: ['https://cdn.example/a.jpg'] },
    },
    {
      name: 'a broken linked inline media is no media',
      data: makePost({
        code: 'TEXT',
        ...WITHOUT_MEDIA,
        text_post_app_info: { linked_inline_media: { video_versions: [] } },
      }),
      expected: { TEXT: [] },
    },
  ])('$name', ({ data, expected }) => {
    expect(urlsByShortcode(data)).toEqual(expected)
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
