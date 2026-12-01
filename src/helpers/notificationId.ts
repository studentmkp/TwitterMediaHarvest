/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { ThreadsPostRef } from '#domain/events/ThreadsPostInteracted'

type TweetNotificationId = `tweet_${string}`
type DownloadNotificationId = `download_${number}`
type FilenameOverwrittenNotificationId = 'filename is overwirrten'
/**
 * `threads_<shortcode>@<username>`. The username rides along so a click can
 * open the post even when nothing about it was cached. Neither a shortcode
 * nor a username can contain `@`.
 */
type ThreadsDownloadFailedNotificationId = `threads_${string}@${string}`

export const makeFilenameNotificationId =
  (): FilenameOverwrittenNotificationId => 'filename is overwirrten'

export const makeTweetFetchErrorNotificationId = (
  tweetId: string
): TweetNotificationId => `tweet_${tweetId}`
export const makeDownloadFailedNotificationId = (
  downloadItemId: number
): DownloadNotificationId => `download_${downloadItemId}`

export const makeThreadsDownloadFailedNotificationId = ({
  shortcode,
  username,
}: ThreadsPostRef): ThreadsDownloadFailedNotificationId =>
  `threads_${shortcode}@${username}`

const threadsIdPattern = /^threads_([\w-]+)@([\w.]+)$/

export const isThreadsDownloadFailedId = (
  id: string
): id is ThreadsDownloadFailedNotificationId =>
  Boolean(id.match(threadsIdPattern))

export const extractThreadsPostRef = (
  id: ThreadsDownloadFailedNotificationId
): ThreadsPostRef => {
  const result = id.match(threadsIdPattern)
  if (!result) throw new Error(`${id} is not a threads notification id.`)
  return { shortcode: result[1], username: result[2] }
}

const tweetIdPattern = /^tweet_(\d+)$/
const downloadIdPattern = /^download_(\d+)$/

export const isTweetFetchId = (id: string): id is TweetNotificationId =>
  Boolean(id.match(tweetIdPattern))

export const isDownloadId = (id: string): id is DownloadNotificationId =>
  Boolean(id.match(downloadIdPattern))

export const isFilenameOverWrittenId: Assert<
  string,
  FilenameOverwrittenNotificationId
> = id => id === 'filename is overwirrten'

export const extractDownloadId = (id: DownloadNotificationId): number => {
  const result = id.match(downloadIdPattern)
  if (!result) throw new Error(`${id} is not a download notification id.`)
  return Number(result[1])
}

export const extractTweetId = (id: TweetNotificationId): string => {
  const result = id.match(tweetIdPattern)
  if (!result) throw new Error(`${id} is not a tweet notification id.`)
  return result[1]
}

type SolutionQuotaWarningId = `solution-quota-warning:${string}`

export const makeSolutionQuotaWarningId = (
  solutionId: string
): SolutionQuotaWarningId => `solution-quota-warning:${solutionId}`

const solutionQuotaWarningPattern = /^solution-quota-warning:(.+)$/

export const isSolutionQuotaWarningId = (
  id: string
): id is SolutionQuotaWarningId =>
  Boolean(id.match(solutionQuotaWarningPattern))

export const extractSolutionId = (id: SolutionQuotaWarningId): string => {
  const result = id.match(solutionQuotaWarningPattern)
  if (!result) throw new Error(`${id} is not a solution quota warning id.`)
  return result[1]
}
