/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventHandler } from '#domain/eventPublisher'
import ThreadsDownloadFailed from '#domain/events/ThreadsDownloadFailed'
import type { IDownloadRecordRepository } from '#domain/repositories/downloadRecord'
import DownloadInterruptReason from '#enums/downloadInterruptReason'
import Platform from '#enums/platform'

/**
 * The Threads counterpart of `notifyDownloadInterrupted`: an interrupted
 * Threads download is reported as a failed Threads post.
 *
 * CAUTION: this handler will remove the download record.
 * The Threads notification cannot retry, so nothing else would clean it up.
 */
export const reportInterruptedThreadsDownload =
  (
    downloadRecordRepo: IDownloadRecordRepository
  ): DomainEventHandler<DownloadInterruptedEvent> =>
  async (event, publisher) => {
    if (event.reason === DownloadInterruptReason.UserCanceled) return

    const { value: record, error } = await downloadRecordRepo.getById(
      event.downloadId
    )
    if (error) return

    const { platform, tweetInfo } = record.mapBy(props => props)
    if (platform !== Platform.Threads) return

    // A Threads record keeps the post in `tweetInfo`.
    const { tweetId: shortcode, screenName: username } = tweetInfo.mapBy(
      props => props
    )
    await publisher.publish(new ThreadsDownloadFailed({ shortcode, username }))
    await downloadRecordRepo.removeById(event.downloadId)
  }
