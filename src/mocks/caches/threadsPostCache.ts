import type { IThreadsPostCache } from '#domain/repositories/threadsPost'
import type { ThreadsPost } from '#domain/valueObjects/threadsPost'
import { toErrorResult } from '#utils/result'

export class MockThreadsPostCache implements IThreadsPostCache {
  async get(_cacheId: string): AsyncResult<ThreadsPost | undefined, Error> {
    return toErrorResult(new Error('Method not implemented.'))
  }

  async save(_item: ThreadsPost): Promise<UnsafeTask> {
    return new Error('Method not implemented.')
  }

  async saveAll(..._items: ThreadsPost[]): Promise<UnsafeTask> {
    return new Error('Method not implemented.')
  }

  async remove(_cacheId: string): Promise<UnsafeTask> {
    return undefined
  }

  async clean(): Promise<UnsafeTask> {
    return new Error('Method not implemented.')
  }
}
