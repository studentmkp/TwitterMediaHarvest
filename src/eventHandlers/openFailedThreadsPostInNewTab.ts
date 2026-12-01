/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventHandler } from '#domain/eventPublisher'
import { tabs } from 'webextension-polyfill'

const threadsPostUrl = ({ username, shortcode }: ThreadsPostEvent) =>
  `https://www.threads.com/@${username}/post/${shortcode}`

/** The Threads counterpart of `openFailedTweetInNewTab`. */
export const openFailedThreadsPostInNewTab: DomainEventHandler<
  ThreadsPostEvent
> = async event => {
  await tabs.create({ url: threadsPostUrl(event) })
}
