/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventHandler } from '#domain/eventPublisher'
import type { DeliveryCoordinator } from '../applicationUseCases/deliveryCoordinator'

export const handleBrowserDispatchFailed =
  (
    deliveryCoordinator: Pick<DeliveryCoordinator, 'onDispatchFailed'>
  ): DomainEventHandler<BrowserDownloadDispatchFailedEvent> =>
  async event => {
    await deliveryCoordinator.onDispatchFailed(event)
  }
