/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { IThreadsPostCache } from '#domain/repositories/threadsPost'
import type { AsyncUseCase } from '#domain/useCases/base'
import { parseThreadsPosts } from '#libs/ThreadsApi/parsers/post'

const tryParse = (text: string): unknown[] => {
  try {
    return [JSON.parse(text)]
  } catch {
    return []
  }
}

/**
 * A streamed GraphQL response sends one JSON document per line.
 * Lines that are not JSON are skipped.
 */
const parseJsonDocuments = (body: string): unknown[] => {
  const whole = tryParse(body)
  return whole.length > 0 ? whole : body.split('\n').flatMap(tryParse)
}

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
    const documents = parseJsonDocuments(body)
    if (documents.length === 0)
      return new SyntaxError('Threads response is not JSON')

    const posts = parseThreadsPosts(documents).filter(post => post.hasMedia)
    if (posts.length === 0) return undefined

    // eslint-disable-next-line no-console
    if (__DEV__) console.debug(`Cache ${posts.length} threads post(s)`)

    return this.infra.threadsPostCache.saveAll(...posts)
  }
}
