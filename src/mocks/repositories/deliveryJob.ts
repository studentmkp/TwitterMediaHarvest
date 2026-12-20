/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DeliveryJob } from '#domain/entities/deliveryJob'
import type { IDeliveryJobRepository } from '#domain/repositories/deliveryJob'
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import { toSuccessResult } from '#utils/result'

export class InMemoryDeliveryJobRepository implements IDeliveryJobRepository {
  private readonly store = new Map<string, DeliveryJob>()

  async getById(jobId: string): AsyncResult<DeliveryJob | undefined> {
    return toSuccessResult(this.store.get(jobId))
  }

  async getByDownloadId(
    downloadId: number
  ): AsyncResult<DeliveryJob | undefined> {
    for (const job of this.store.values()) {
      if (job.findAssetByDownloadId(downloadId)) {
        return toSuccessResult(job)
      }
    }
    return toSuccessResult(undefined)
  }

  async listUnsettled(): AsyncResult<DeliveryJob[]> {
    const unsettled = Array.from(this.store.values()).filter(
      job => job.status !== DeliveryJobStatus.Completed
    )
    return toSuccessResult(unsettled)
  }

  async save(job: DeliveryJob): Promise<UnsafeTask> {
    this.store.set(job.id.value, job)
    return undefined
  }

  async removeById(jobId: string): Promise<UnsafeTask> {
    this.store.delete(jobId)
    return undefined
  }

  clear(): void {
    this.store.clear()
  }
}
