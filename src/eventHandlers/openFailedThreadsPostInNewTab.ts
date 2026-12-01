/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventHandler } from '#domain/eventPublisher'
import Platform from '#enums/platform'
import { makePostUrl } from '#helpers/postUrl'
import { tabs } from 'webextension-polyfill'

/** The Threads counterpart of `openFailedTweetInNewTab`. */
export const openFailedThreadsPostInNewTab: DomainEventHandler<
  ThreadsPostEvent
> = async event => {
  await tabs.create({
    url: makePostUrl(Platform.Threads, {
      postId: event.shortcode,
      username: event.username,
    }),
  })
}
