/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { IExpirableCache } from '#domain/repositories/cache'
import type { IThreadsPostCache } from '#domain/repositories/threadsPost'
import type { PropsOf } from '#domain/valueObjects/base'
import { ThreadsAuthor } from '#domain/valueObjects/threadsAuthor'
import {
  ThreadsMedia,
  ThreadsMediaType,
} from '#domain/valueObjects/threadsMedia'
import { ThreadsPost } from '#domain/valueObjects/threadsPost'
import { toErrorResult, toSuccessResult } from '#utils/result'
import {
  isExpired as isExpiredWith,
  makeJsonResponse,
} from './expirableResponse'
import Joi from 'joi'

const mediaPropsSchema: Joi.ObjectSchema<PropsOf<ThreadsMedia>> = Joi.object({
  type: Joi.valid(ThreadsMediaType.Image, ThreadsMediaType.Video).required(),
  index: Joi.number().required(),
  url: Joi.string().required(),
  altText: Joi.string().optional(),
})

const authorPropsSchema: Joi.ObjectSchema<PropsOf<ThreadsAuthor>> = Joi.object({
  userId: Joi.string().required(),
  username: Joi.string().required(),
  displayName: Joi.string().allow('').required(),
})

type ThreadsPostSchema = Omit<PropsOf<ThreadsPost>, 'author' | 'medias'> & {
  author: PropsOf<ThreadsAuthor>
  medias: PropsOf<ThreadsMedia>[]
}

const postPropsSchema: Joi.ObjectSchema<ThreadsPostSchema> = Joi.object({
  id: Joi.string().required(),
  shortcode: Joi.string().required(),
  createdAt: Joi.date().required(),
  content: Joi.string().allow('').required(),
  author: authorPropsSchema.required(),
  medias: Joi.array().items(mediaPropsSchema).required(),
})

const CACHE_TIME = 86400 as const // 24 hours
const CACHE_NAME = 'threads-response' as const

const isExpired = (response: Response, now: number) =>
  isExpiredWith(response, now, CACHE_TIME)

export class ThreadsPostCache
  implements IThreadsPostCache, IExpirableCache<ThreadsPost>
{
  private cache?: Cache

  protected async getCache() {
    return (this.cache ??= await caches.open(CACHE_NAME))
  }

  /**
   * @param cacheId post shortcode
   */
  async get(cacheId: string): AsyncResult<ThreadsPost | undefined, Error> {
    try {
      const cache = await this.getCache()
      const response = await cache.match(makeRequest(cacheId))
      if (!response) return toSuccessResult(undefined)

      const { value, error } = postPropsSchema.validate(await response.json())
      if (error) return toErrorResult(error)

      return toSuccessResult(
        ThreadsPost.create({
          ...value,
          author: ThreadsAuthor.create(value.author),
          medias: value.medias.map(ThreadsMedia.create),
        })
      )
    } catch (error) {
      return toErrorResult(error as Error)
    }
  }

  async save(item: ThreadsPost): Promise<UnsafeTask> {
    try {
      const cache = await this.getCache()
      const request = makeRequest(item.shortcode)

      // Same as TweetResponseCache.save: don't risk a usable hit to refresh it.
      const cached = await cache.match(request)
      if (cached && !isExpired(cached, Date.now())) return undefined

      const payload = JSON.stringify(item)
      const put = () =>
        cache.put(request, makeJsonResponse(payload, CACHE_TIME))

      await put().catch(put)
      return undefined
    } catch (error) {
      return error as Error
    }
  }

  async saveAll(...items: ThreadsPost[]): Promise<UnsafeTask> {
    if (items.length === 0) return
    const errors = await Promise.all(items.map(item => this.save(item)))
    if (errors.some(error => error))
      return new AggregateError(
        errors.filter(Boolean),
        'Failed to cache some threads posts'
      )
  }

  async remove(cacheId: string): Promise<UnsafeTask> {
    try {
      const cache = await this.getCache()
      await cache.delete(makeRequest(cacheId))
      return undefined
    } catch (error) {
      return error as Error
    }
  }

  async clean(): Promise<UnsafeTask> {
    try {
      await caches.delete(CACHE_NAME)
      this.cache = undefined
      return undefined
    } catch (error) {
      return error as Error
    }
  }

  async evictExpired(): Promise<UnsafeTask> {
    try {
      const cache = await this.getCache()
      const now = Date.now()
      const requests = await cache.keys()
      await Promise.all(
        requests.map(async request => {
          const response = await cache.match(request)
          if (!response || isExpired(response, now)) await cache.delete(request)
        })
      )
      return undefined
    } catch (error) {
      return error as Error
    }
  }
}

const makeRequest = (shortcode: string): Request =>
  new Request(`http://mediaharvest.local/threads/posts/${shortcode}`)
