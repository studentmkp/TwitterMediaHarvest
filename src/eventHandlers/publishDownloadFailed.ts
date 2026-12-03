/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventHandler } from '#domain/eventPublisher'
import DownloadFailed from '#domain/events/DownloadFailed'
import type { IDownloadRecordRepository } from '#domain/repositories/downloadRecord'
import Platform from '#enums/platform'

type Options = {
  /** Interruptions that are not failures (e.g. the user canceled). */
  ignoredReasons: ReadonlyArray<string>
}

/**
 * Turns an interrupted X download into a `DownloadFailed`, so its handlers get
 * the tweet from the event instead of each looking up the download record.
 *
 * Threads downloads are handled by `reportInterruptedThreadsDownload`.
 */
export const publishDownloadFailed =
  (
    downloadRecordRepo: IDownloadRecordRepository,
    { ignoredReasons }: Options
  ): DomainEventHandler<DownloadInterruptedEvent> =>
  async (event, publisher) => {
    // TODO: Should we ignore `USER_SHUTDOWN`?
    if (ignoredReasons.includes(event.reason)) return

    // eslint-disable-next-line no-console
    console.log('Download was interrupted. Reason:', event.reason)

    const { value: downloadRecord, error } = await downloadRecordRepo.getById(
      event.downloadId
    )
    if (error) return

    const { platform, tweetInfo, downloadConfig } = downloadRecord.mapBy(
      props => props
    )
    if (platform !== Platform.X) return

    await publisher.publish(
      new DownloadFailed({
        downloadId: event.downloadId,
        reason: event.reason,
        tweetInfo,
        downloadConfig,
      })
    )
  }
