/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventHandler } from '#domain/eventPublisher'
import type { Notifier } from '#domain/notifier'
import { MediaDownloadNotificationConfig } from '#helpers/notificationConfig'
import { makeDownloadFailedNotificationId } from '#helpers/notificationId'
import type { Notifications } from 'webextension-polyfill'

export const notifyDownloadFailed =
  (
    notifier: Notifier<Notifications.CreateNotificationOptions>
  ): DomainEventHandler<DownloadFailedEvent> =>
  async event => {
    const notificationConfig = MediaDownloadNotificationConfig.error(
      event.tweetInfo.mapBy(props => props),
      event.occuredAt
    )

    await notifier.notify(
      makeDownloadFailedNotificationId(event.downloadId),
      notificationConfig
    )
  }
