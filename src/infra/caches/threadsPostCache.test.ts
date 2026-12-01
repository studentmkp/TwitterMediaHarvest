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
import { ThreadsPostCache } from './threadsPostCache'

const CACHE_TIME = 86400 // 24 hours, in seconds

/** Minimal in-memory stand-in for the Cache API. */
class FakeCache {
  readonly store = new Map<string, Response>()

  async keys(): Promise<Request[]> {
    return [...this.store.keys()].map(url => new Request(url))
  }

  async match(request: Request): Promise<Response | undefined> {
    return this.store.get(request.url)?.clone()
  }

  async put(request: Request, response: Response): Promise<void> {
    this.store.set(request.url, response)
  }

  async delete(request: Request): Promise<boolean> {
    return this.store.delete(request.url)
  }
}

class TestableThreadsPostCache extends ThreadsPostCache {
  constructor(private fakeCache: FakeCache) {
    super()
  }

  protected async getCache() {
    return this.fakeCache as unknown as Cache
  }
}

const makePost = (shortcode = 'DfaNgswkQPG') =>
  ThreadsPost.create({
    id: '4024588638696309702',
    shortcode,
    createdAt: new Date(1793988374 * 1000),
    content: 'hello',
    author: ThreadsAuthor.create({
      userId: '63055343223',
      username: 'zuck',
      displayName: 'Mark Zuckerberg',
    }),
    medias: [
      ThreadsMedia.create({
        type: ThreadsMediaType.Image,
        index: 0,
        url: 'https://cdn.example/a.webp',
        altText: 'A cat',
      }),
      ThreadsMedia.create({
        type: ThreadsMediaType.Video,
        index: 1,
        url: 'https://cdn.example/b.mp4',
      }),
    ],
  })

const urlOf = (shortcode: string) =>
  `http://mediaharvest.local/threads/posts/${shortcode}`

const makeResponseWithDate = (date: string, body = '{}'): Response =>
  new Response(body, { headers: { Date: date } })

describe('ThreadsPostCache', () => {
  let fakeCache: FakeCache
  let cache: TestableThreadsPostCache

  beforeEach(() => {
    fakeCache = new FakeCache()
    cache = new TestableThreadsPostCache(fakeCache)
  })

  afterEach(() => jest.useRealTimers())

  it('gets a saved post by its shortcode', async () => {
    const post = makePost()
    await expect(cache.save(post)).resolves.toBeUndefined()

    const { value, error } = await cache.get('DfaNgswkQPG')

    expect(error).toBeUndefined()
    expect(value).toBeInstanceOf(ThreadsPost)
    expect(value).toEqual(post)
  })

  it('gets nothing for an unknown shortcode', async () => {
    await expect(cache.get('unknown')).resolves.toEqual({ value: undefined })
  })

  it('saves all posts', async () => {
    await cache.saveAll(makePost('A'), makePost('B'))

    expect([...fakeCache.store.keys()]).toEqual([urlOf('A'), urlOf('B')])
  })

  it.each([
    { name: 'fresh entry is kept', ageSeconds: CACHE_TIME - 60, kept: true },
    {
      name: 'stale entry is replaced',
      ageSeconds: CACHE_TIME + 60,
      kept: false,
    },
  ])('on save, $name', async ({ ageSeconds, kept }) => {
    const old = makeResponseWithDate(
      new Date(Date.now() - ageSeconds * 1000).toUTCString(),
      'old'
    )
    fakeCache.store.set(urlOf('DfaNgswkQPG'), old)

    await cache.save(makePost())

    expect(fakeCache.store.get(urlOf('DfaNgswkQPG')) === old).toBe(kept)
  })

  it('fails to get an entry that is not a post', async () => {
    fakeCache.store.set(
      urlOf('broken'),
      makeResponseWithDate(new Date().toUTCString(), '{"shortcode":1}')
    )

    const { error } = await cache.get('broken')

    expect(error).toBeInstanceOf(Error)
  })

  it.each([
    { name: 'fresh entry', ageSeconds: CACHE_TIME - 60, kept: true },
    { name: 'stale entry', ageSeconds: CACHE_TIME + 60, kept: false },
  ])('evictExpired handles a $name', async ({ ageSeconds, kept }) => {
    fakeCache.store.set(
      urlOf('A'),
      makeResponseWithDate(
        new Date(Date.now() - ageSeconds * 1000).toUTCString()
      )
    )

    await expect(cache.evictExpired()).resolves.toBeUndefined()

    expect(fakeCache.store.has(urlOf('A'))).toBe(kept)
  })
})
