/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventHandler } from '#domain/eventPublisher'
import type { Notifier } from '#domain/notifier'
import type { IDownloadRecordRepository } from '#domain/repositories/downloadRecord'
import DownloadInterruptReason from '#enums/downloadInterruptReason'
import Platform from '#enums/platform'
import { MediaDownloadNotificationConfig } from '#helpers/notificationConfig'
import { makeDownloadFailedNotificationId } from '#helpers/notificationId'
import type { Notifications } from 'webextension-polyfill'

/** Threads downloads are handled by `reportInterruptedThreadsDownload`. */
export const notifyDownloadInterrupted =
  (
    notifier: Notifier<Notifications.CreateNotificationOptions>,
    downloadRecordRepo: IDownloadRecordRepository
  ): DomainEventHandler<DownloadInterruptedEvent> =>
  async event => {
    // TODO: Should we ignore `USER_SHUTDOWN`?
    if (event.reason === DownloadInterruptReason.UserCanceled) return

    // eslint-disable-next-line no-console
    console.log('Download was interrupted. Reason:', event.reason)

    const { value: downloadRecord, error } = await downloadRecordRepo.getById(
      event.downloadId
    )
    if (error) return

    const { platform, tweetInfo } = downloadRecord.mapBy(props => props)
    if (platform !== Platform.X) return

    const notificationConfig = MediaDownloadNotificationConfig.error(
      tweetInfo.mapBy(props => props),
      event.occuredAt
    )

    await notifier.notify(
      makeDownloadFailedNotificationId(event.downloadId),
      notificationConfig
    )
  }
