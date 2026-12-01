import { ThreadsPostCache } from '#infra/caches/threadsPostCache'
import { TweetResponseCache } from '#infra/caches/tweetResponseCache'

export const tweetResponseCache = new TweetResponseCache()
export const threadsPostCache = new ThreadsPostCache()
