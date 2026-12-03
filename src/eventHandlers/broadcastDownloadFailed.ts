/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventHandler } from '#domain/eventPublisher'
import { DownloadFailedMessage } from '#libs/webExtMessage'

type BroadcastToPages = (message: DownloadFailedMessage) => Promise<void>

/**
 * Tells the pages that a download failed after the browser took it, so the
 * download button of its tweet shows the failure. By then the page has already
 * been answered that the download started.
 */
export const broadcastDownloadFailed =
  (broadcast: BroadcastToPages): DomainEventHandler<DownloadFailedEvent> =>
  async event => {
    await broadcast(
      new DownloadFailedMessage({
        tweetId: event.tweetInfo.tweetId,
        reason: event.reason,
      })
    )
  }
