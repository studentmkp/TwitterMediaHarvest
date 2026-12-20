/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventPublisher } from '#domain/eventPublisher'
import DownloadCompleted from '#domain/events/DownloadCompleted'
import DownloadInterrupted from '#domain/events/DownloadInterrupted'
import type { IDeliveryJobRepository } from '#domain/repositories/deliveryJob'
import type { IDownloadRepository } from '#domain/repositories/download'
import type { IDownloadRecordRepository } from '#domain/repositories/downloadRecord'
import type { AsyncUseCase } from '#domain/useCases/base'
import { MediaFileDeliveryStatus } from '#enums/deliveryStatus'
import type { DownloadScheduler } from '#infra/delivery/downloadScheduler'
import type { RetryScheduler } from '#infra/delivery/retryScheduler'
import type { IBlobUrlDelivery } from '#infra/media/blobUrlDelivery'
import type { DeliveryCoordinator } from './deliveryCoordinator'

export type ReconcileDownloadsDeps = {
  deliveryJobRepo: IDeliveryJobRepository
  downloadRecordRepo: IDownloadRecordRepository
  downloadRepo: IDownloadRepository
  deliveryCoordinator: DeliveryCoordinator
  downloadScheduler: DownloadScheduler
  retryScheduler: RetryScheduler
  eventPublisher: DomainEventPublisher
  blobUrlDelivery?: IBlobUrlDelivery
  now?: () => number
}

/**
 * MV3 Service Worker startup / wakeup reconciliation use case.
 *
 * Reconciles persisted unsettled `DeliveryJob`s and orphaned `DownloadRecord`s
 * against `chrome.downloads.search()` so downloads that finished or failed
 * while the Service Worker was suspended are never lost.
 */
export class ReconcileDownloads implements AsyncUseCase<void, void> {
  private inflight: Promise<void> | undefined
  private readonly now: () => number

  constructor(readonly deps: ReconcileDownloadsDeps) {
    this.now = deps.now ?? (() => Date.now())
  }

  async process(): Promise<void> {
    if (this.inflight) return this.inflight

    this.inflight = this.reconcile().finally(() => {
      this.inflight = undefined
    })
    return this.inflight
  }

  private async reconcile(): Promise<void> {
    const currentNow = this.now()
    const { value: unsettledJobs } =
      await this.deps.deliveryJobRepo.listUnsettled()
    const { value: allRecords } = await this.deps.downloadRecordRepo.getAll()

    const handledDownloadIds = new Set<number>()
    const activeDownloadIds = new Set<number>()
    let hasDueRetries = false
    let earliestFutureRetryAt: number | undefined

    for (const job of unsettledJobs ?? []) {
      for (const asset of job.items) {
        switch (asset.status) {
          case MediaFileDeliveryStatus.Downloading: {
            if (asset.downloadId === undefined) {
              // SW suspended mid-pipeline before browser download started.
              await this.deps.deliveryCoordinator.requeueAsset(
                job.id.value,
                asset.assetKey
              )
              break
            }

            const downloadId = asset.downloadId
            handledDownloadIds.add(downloadId)
            const item = await this.deps.downloadRepo.getById(downloadId)

            if (!item) {
              await this.deps.blobUrlDelivery?.revokeForDownload(downloadId)
              await this.deps.deliveryCoordinator.handleOrphanedAsset(
                job.id.value,
                asset.assetKey,
                downloadId
              )
              break
            }

            if (item.state === 'complete') {
              await this.deps.blobUrlDelivery?.revokeForDownload(downloadId)
              await this.deps.deliveryCoordinator.onDownloadCompleted(
                new DownloadCompleted(downloadId)
              )
              await this.deps.downloadRecordRepo.removeById(downloadId)
            } else if (item.state === 'interrupted') {
              await this.deps.blobUrlDelivery?.revokeForDownload(downloadId)
              await this.deps.deliveryCoordinator.onDownloadInterrupted(
                new DownloadInterrupted(downloadId, item.error ?? 'unknown')
              )
            } else {
              activeDownloadIds.add(downloadId)
              this.deps.downloadScheduler.trackInFlight(
                job.id.value,
                asset.assetKey,
                asset.url,
                downloadId
              )
            }
            break
          }

          case MediaFileDeliveryStatus.Queued: {
            await this.deps.deliveryCoordinator.requeueAsset(
              job.id.value,
              asset.assetKey
            )
            break
          }

          case MediaFileDeliveryStatus.Retrying: {
            const dueAt = asset.nextRetryAt ?? 0
            if (dueAt <= currentNow) {
              hasDueRetries = true
            } else if (
              earliestFutureRetryAt === undefined ||
              dueAt < earliestFutureRetryAt
            ) {
              earliestFutureRetryAt = dueAt
            }
            break
          }

          default:
            break
        }
      }
    }

    if (hasDueRetries) {
      await this.deps.deliveryCoordinator.processDueRetries(currentNow)
    } else if (earliestFutureRetryAt !== undefined) {
      await this.deps.retryScheduler.schedule(earliestFutureRetryAt)
    }

    // Reconcile orphaned DownloadRecords not covered by unsettled jobs
    for (const record of allRecords ?? []) {
      const downloadId = record.mapBy(props => props.downloadId)
      if (
        handledDownloadIds.has(downloadId) ||
        activeDownloadIds.has(downloadId)
      ) {
        continue
      }

      const item = await this.deps.downloadRepo.getById(downloadId)
      if (!item) {
        await this.deps.downloadRecordRepo.removeById(downloadId)
        continue
      }

      if (item.state === 'in_progress') continue

      await this.deps.blobUrlDelivery?.revokeForDownload(downloadId)
      if (item.state === 'complete') {
        await this.deps.eventPublisher.publish(
          new DownloadCompleted(downloadId)
        )
        await this.deps.downloadRecordRepo.removeById(downloadId)
      } else if (item.state === 'interrupted') {
        await this.deps.eventPublisher.publish(
          new DownloadInterrupted(downloadId, item.error ?? 'unknown')
        )
        await this.deps.downloadRecordRepo.removeById(downloadId)
      }
    }
  }
}
