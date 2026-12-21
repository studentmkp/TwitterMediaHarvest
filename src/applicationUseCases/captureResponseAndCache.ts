/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { ICache } from '#domain/repositories/cache'
import type { AsyncUseCase } from '#domain/useCases/base'
import type { Tweet } from '#domain/valueObjects/tweet'
import { extractMediaTweetsFromGraph } from '#libs/XApi/parsers/graphExtractor'
import type { ResponseType } from '#libs/webExtMessage'
import { isErrorResult, toErrorResult, toSuccessResult } from '#utils/result'

export interface CaptureResponseAndCacheCommand {
  type: ResponseType | string
  body: string
}

export interface InfraProvider {
  tweetResponseCache: ICache<Tweet>
}

export class CaptureResponseAndCache implements AsyncUseCase<
  CaptureResponseAndCacheCommand,
  UnsafeTask
> {
  constructor(readonly infra: InfraProvider) {}

  protected cacheTweets(tweets: Tweet[]) {
    if (tweets.length === 0) return undefined

    if (__DEV__)
      // eslint-disable-next-line no-console
      console.debug(`Cache ${tweets.length} tweet(s)`)

    return this.infra.tweetResponseCache.saveAll(...tweets)
  }

  async process({
    type,
    body,
  }: CaptureResponseAndCacheCommand): Promise<UnsafeTask<Error>> {
    // eslint-disable-next-line no-console
    if (__DEV__) console.debug(`Cache tweet response ${type}`)

    const jsonResult = parseJSON(body)
    if (isErrorResult(jsonResult)) {
      // eslint-disable-next-line no-console
      console.error(jsonResult.error)
      return jsonResult.error
    }

    const mediaTweets = extractMediaTweetsFromGraph(jsonResult.value)
    if (mediaTweets.length === 0) return undefined

    const error = await this.cacheTweets(mediaTweets)
    if (error) {
      // eslint-disable-next-line no-console
      console.error(error)
    }

    return error
  }
}

const parseJSON = (body: string) => {
  try {
    const content = JSON.parse(body)
    return toSuccessResult(content)
  } catch (error) {
    return toErrorResult(error as Error)
  }
}
