/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventHandler } from '#domain/eventPublisher'
import type { Notifier } from '#domain/notifier'
import { ThreadsDownloadFailedNotificationConfig } from '#helpers/notificationConfig'
import { makeThreadsDownloadFailedNotificationId } from '#helpers/notificationId'
import type { Notifications } from 'webextension-polyfill'

export const notifyThreadsDownloadFailed =
  (
    notifier: Notifier<Notifications.CreateNotificationOptions>
  ): DomainEventHandler<ThreadsPostEvent> =>
  async ({ shortcode, username, occuredAt }) => {
    await notifier.notify(
      makeThreadsDownloadFailedNotificationId({ shortcode, username }),
      ThreadsDownloadFailedNotificationConfig.error(
        { shortcode, username },
        occuredAt
      )
    )
  }
