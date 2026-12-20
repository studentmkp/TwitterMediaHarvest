/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DeliveryJob } from '../entities/deliveryJob'

export interface IDeliveryJobRepository {
  getById(jobId: string): AsyncResult<DeliveryJob | undefined>
  getByDownloadId(downloadId: number): AsyncResult<DeliveryJob | undefined>
  listUnsettled(): AsyncResult<DeliveryJob[]>
  save(job: DeliveryJob): Promise<UnsafeTask>
  removeById(jobId: string): Promise<UnsafeTask>
}
