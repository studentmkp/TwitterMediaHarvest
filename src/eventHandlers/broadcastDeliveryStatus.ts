/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventHandler } from '#domain/eventPublisher'
import Platform from '#enums/platform'
import { DownloadStatusChangedMessage } from '#libs/webExtMessage'

type BroadcastFn = (message: DownloadStatusChangedMessage) => Promise<void>

type BroadcastByPlatform = {
  [Platform.X]: BroadcastFn
  [Platform.Threads]: BroadcastFn
}

export const broadcastDeliveryStatus =
  (
    broadcasters: BroadcastByPlatform
  ): DomainEventHandler<DeliveryJobStatusChangedEvent> =>
  async event => {
    const broadcast = broadcasters[event.platform]
    if (!broadcast) return

    await broadcast(
      new DownloadStatusChangedMessage({
        platform: event.platform,
        postId: event.postId,
        status: event.status,
        completedCount: event.completedCount,
        totalCount: event.totalCount,
        ...(event.lastErrorReason ? { reason: event.lastErrorReason } : {}),
      })
    )
  }
