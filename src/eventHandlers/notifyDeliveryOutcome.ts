/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventHandler } from '#domain/eventPublisher'
import type { Notifier } from '#domain/notifier'
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import { DownloadErrorCategory } from '#enums/downloadErrorCategory'
import Platform from '#enums/platform'
import {
  MediaDownloadNotificationConfig,
  ThreadsDownloadFailedNotificationConfig,
} from '#helpers/notificationConfig'
import {
  makeDownloadFailedNotificationId,
  makeThreadsDownloadFailedNotificationId,
  makeTweetFetchErrorNotificationId,
} from '#helpers/notificationId'
import type { Notifications } from 'webextension-polyfill'

export const notifyDeliveryOutcome =
  (
    notifier: Notifier<Notifications.CreateNotificationOptions>
  ): DomainEventHandler<DeliveryJobStatusChangedEvent> =>
  async event => {
    if (event.silent) return
    if (
      event.status !== DeliveryJobStatus.PartialFailed &&
      event.status !== DeliveryJobStatus.Failed
    ) {
      return
    }

    const postInfo = {
      screenName: event.screenName,
      tweetId: event.postId,
    }

    if (event.platform === Platform.Threads) {
      const notificationId = makeThreadsDownloadFailedNotificationId({
        shortcode: event.postId,
        username: event.screenName,
      })

      if (
        event.lastErrorCategory === DownloadErrorCategory.UnrecoverableLocal
      ) {
        await notifier.notify(
          notificationId,
          MediaDownloadNotificationConfig.unrecoverableLocalError(
            postInfo,
            event.lastErrorReason ?? 'FILE_FAILED',
            event.occuredAt
          )
        )
        return
      }

      await notifier.notify(
        notificationId,
        ThreadsDownloadFailedNotificationConfig.error(
          { shortcode: event.postId, username: event.screenName },
          event.occuredAt
        )
      )
      return
    }

    // Platform.X
    if (event.lastErrorCategory === DownloadErrorCategory.UnrecoverableLocal) {
      await notifier.notify(
        makeTweetFetchErrorNotificationId(event.postId),
        MediaDownloadNotificationConfig.unrecoverableLocalError(
          postInfo,
          event.lastErrorReason ?? 'FILE_FAILED',
          event.occuredAt
        )
      )
      return
    }

    const notificationId =
      event.lastDownloadId !== undefined
        ? makeDownloadFailedNotificationId(event.lastDownloadId)
        : makeTweetFetchErrorNotificationId(event.postId)

    const options =
      event.status === DeliveryJobStatus.PartialFailed
        ? MediaDownloadNotificationConfig.partialFailed(
            postInfo,
            { succeeded: event.completedCount, total: event.totalCount },
            event.occuredAt
          )
        : MediaDownloadNotificationConfig.error(postInfo, event.occuredAt)

    await notifier.notify(notificationId, options)
  }
