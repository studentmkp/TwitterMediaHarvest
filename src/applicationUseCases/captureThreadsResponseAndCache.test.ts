/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { ThreadsMediaType } from '#domain/valueObjects/threadsMedia'
import { ThreadsMediaCode } from '#libs/ThreadsApi/types'
import { MockThreadsPostCache } from '#mocks/caches/threadsPostCache'
import { CaptureThreadsResponseAndCache } from './captureThreadsResponseAndCache'
import fs from 'node:fs'
import path from 'node:path'

const readFixture = (name: string) =>
  fs
    .readFileSync(
      path.resolve(
        __dirname,
        '../libs/ThreadsApi/parsers/test-data',
        `${name}.json`
      )
    )
    .toString()

const readTestData = (shortcode: string) => readFixture(`post-${shortcode}`)

/** One JSON document per line, as a streamed GraphQL response sends them. */
const oneLine = (body: string) => JSON.stringify(JSON.parse(body))

const textPost = JSON.stringify({
  pk: '1',
  code: 'TEXT',
  taken_at: 1700000000,
  media_type: ThreadsMediaCode.Text,
  user: { pk: '2', username: 'someone' },
  image_versions2: { candidates: [] },
})

describe('CaptureThreadsResponseAndCache', () => {
  const cache = new MockThreadsPostCache()
  const useCase = new CaptureThreadsResponseAndCache({
    threadsPostCache: cache,
  })

  afterEach(() => jest.restoreAllMocks())

  it.each([
    { name: 'single image post', shortcode: 'DgIVbi0JQPd' },
    { name: 'single video post', shortcode: 'DeZtrvAEfEr' },
    { name: 'mixed carousel post', shortcode: 'DfaNgswkQPG' },
  ])('caches the $name', async ({ shortcode }) => {
    const saveAll = jest.spyOn(cache, 'saveAll').mockResolvedValue(undefined)

    await expect(
      useCase.process({ body: readTestData(shortcode) })
    ).resolves.toBeUndefined()

    const saved = saveAll.mock.calls[0]!.map(post => post.shortcode)
    expect(saved).toContain(shortcode)
  })

  it.each([
    {
      name: 'home feed',
      body: readFixture('graphql-home-feed'),
      expected: ['DgZvjmYknMc'],
    },
    {
      name: 'search results',
      body: readFixture('graphql-search'),
      expected: ['DgZytDKmKGj', 'DfPnU6XjVJL', 'DgZsrcEm9Ge'],
    },
    {
      name: 'profile reposts',
      body: readFixture('graphql-profile-reposts'),
      expected: ['CylrUVnrFbi', 'CwP2yyiL15R'],
    },
    {
      name: 'streamed response',
      body: [
        oneLine(readFixture('graphql-home-feed')),
        oneLine(readFixture('graphql-profile-reposts')),
        '',
      ].join('\n'),
      expected: ['DgZvjmYknMc', 'CylrUVnrFbi', 'CwP2yyiL15R'],
    },
    {
      name: 'streamed response with a broken line',
      body: [oneLine(readFixture('graphql-home-feed')), '{"data":'].join('\n'),
      expected: ['DgZvjmYknMc'],
    },
  ])('caches the posts with media of a $name', async ({ body, expected }) => {
    const saveAll = jest.spyOn(cache, 'saveAll').mockResolvedValue(undefined)

    await expect(useCase.process({ body })).resolves.toBeUndefined()

    expect(saveAll.mock.calls[0]!.map(post => post.shortcode)).toEqual(expected)
  })

  it('caches the full copy of a post when a copy without media comes first', async () => {
    const saveAll = jest.spyOn(cache, 'saveAll').mockResolvedValue(undefined)
    const data = JSON.parse(readFixture('graphql-search'))
    const [first, second] = data.data.searchResults.edges.map(
      (edge: { node: { thread: { thread_items: { post: object }[] } } }) =>
        edge.node.thread.thread_items[0]!.post
    )
    // A copy of DfPnU6XjVJL without media, quoted by the post before it.
    first.text_post_app_info = {
      share_info: {
        quoted_post: {
          ...second,
          media_type: ThreadsMediaCode.Text,
          image_versions2: null,
          video_versions: null,
        },
      },
    }

    await expect(
      useCase.process({ body: JSON.stringify(data) })
    ).resolves.toBeUndefined()

    const saved = saveAll.mock.calls[0]!.find(
      post => post.shortcode === 'DfPnU6XjVJL'
    )
    expect(
      saved?.medias.map(media => media.mapBy(props => props.type))
    ).toEqual([ThreadsMediaType.Video])
  })

  it('does not cache posts without media', async () => {
    const saveAll = jest.spyOn(cache, 'saveAll')

    await expect(useCase.process({ body: textPost })).resolves.toBeUndefined()

    expect(saveAll).not.toHaveBeenCalled()
  })

  it('fails on a body that is not JSON', async () => {
    const saveAll = jest.spyOn(cache, 'saveAll')

    await expect(useCase.process({ body: '<html>' })).resolves.toBeInstanceOf(
      Error
    )
    expect(saveAll).not.toHaveBeenCalled()
  })

  it('passes on a cache error', async () => {
    const error = new Error('quota')
    jest.spyOn(cache, 'saveAll').mockResolvedValue(error)

    await expect(
      useCase.process({ body: readTestData('DgIVbi0JQPd') })
    ).resolves.toBe(error)
  })
})
