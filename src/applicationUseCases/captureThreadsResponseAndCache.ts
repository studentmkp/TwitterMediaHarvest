/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { IThreadsPostCache } from '#domain/repositories/threadsPost'
import type { AsyncUseCase } from '#domain/useCases/base'
import { parseThreadsPosts } from '#libs/ThreadsApi/parsers/post'

export interface CaptureThreadsResponseAndCacheCommand {
  /** JSON text that contains Threads posts. */
  body: string
}

export interface InfraProvider {
  threadsPostCache: IThreadsPostCache
}

export class CaptureThreadsResponseAndCache implements AsyncUseCase<
  CaptureThreadsResponseAndCacheCommand,
  UnsafeTask
> {
  constructor(readonly infra: InfraProvider) {}

  async process({
    body,
  }: CaptureThreadsResponseAndCacheCommand): Promise<UnsafeTask> {
    let data: unknown
    try {
      data = JSON.parse(body)
    } catch (error) {
      return error as Error
    }

    const posts = parseThreadsPosts(data).filter(post => post.hasMedia)
    if (posts.length === 0) return undefined

    // eslint-disable-next-line no-console
    if (__DEV__) console.debug(`Cache ${posts.length} threads post(s)`)

    return this.infra.threadsPostCache.saveAll(...posts)
  }
}
