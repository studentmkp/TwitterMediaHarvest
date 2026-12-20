/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventHandler } from '#domain/eventPublisher'
import type { Notifier } from '#domain/notifier'
import { TweetFetchErrorNotificationConfig } from '#helpers/notificationConfig'
import { makeTweetFetchErrorNotificationId } from '#helpers/notificationId'
import type { Notifications } from 'webextension-polyfill'

export const notifyTweetParsingFailed =
  (
    notifier: Notifier<Notifications.CreateNotificationOptions>
  ): DomainEventHandler<TweetInfoEvent> =>
  async event => {
    await notifier.notify(
      makeTweetFetchErrorNotificationId(event.tweetInfo.tweetId),
      TweetFetchErrorNotificationConfig.failedToParseTweetInfo()
    )
  }
