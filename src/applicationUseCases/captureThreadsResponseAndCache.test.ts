/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { MockThreadsPostCache } from '#mocks/caches/threadsPostCache'
import { CaptureThreadsResponseAndCache } from './captureThreadsResponseAndCache'
import fs from 'node:fs'
import path from 'node:path'

const readTestData = (shortcode: string) =>
  fs
    .readFileSync(
      path.resolve(
        __dirname,
        '../libs/ThreadsApi/parsers/test-data',
        `post-${shortcode}.json`
      )
    )
    .toString()

const textPost = JSON.stringify({
  pk: '1',
  code: 'TEXT',
  taken_at: 1700000000,
  media_type: 19,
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
