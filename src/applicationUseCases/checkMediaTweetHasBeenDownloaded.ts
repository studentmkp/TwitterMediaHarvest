/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { IDeliveryJobRepository } from '#domain/repositories/deliveryJob'
import type { IDownloadHistoryRepository } from '#domain/repositories/downloadHistory'
import type { AsyncUseCase } from '#domain/useCases/base'
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import { metrics } from '@sentry/browser'

type CheckMediaTweetHasBeenDownloadedCommand = {
  tweetId: string
}

export type CheckDownloadStatusResult = {
  isExist: boolean
  deliveryStatus?: DeliveryJobStatus
  completedCount?: number
  totalCount?: number
}

export type InfraProvider = {
  downloadHistoryRepo: IDownloadHistoryRepository
  deliveryJobRepo?: IDeliveryJobRepository
}

/**
 * Checks whether a post has been completely downloaded (in `DownloadHistory`)
 * or has an unsettled `DeliveryJob` (Queued / Downloading / PartialFailed / Failed).
 */
export class CheckMediaTweetHasBeenDownloaded implements AsyncUseCase<
  CheckMediaTweetHasBeenDownloadedCommand,
  CheckDownloadStatusResult
> {
  constructor(readonly infra: InfraProvider) {}

  async process(
    command: CheckMediaTweetHasBeenDownloadedCommand
  ): Promise<CheckDownloadStatusResult> {
    if (__METRICS__)
      metrics.count('useCase.checkMediaTweetHasBeenDownloaded.invoked', 1)

    const { value: hasBeenDownloaded, error } =
      await this.infra.downloadHistoryRepo.hasTweetId(command.tweetId)

    if (error) {
      // eslint-disable-next-line no-console
      console.error(error)
      return { isExist: false }
    }

    if (hasBeenDownloaded) {
      return {
        isExist: true,
        deliveryStatus: DeliveryJobStatus.Completed,
      }
    }

    if (this.infra.deliveryJobRepo) {
      const { value: job, error: jobError } =
        await this.infra.deliveryJobRepo.getById(command.tweetId)
      if (jobError) {
        // eslint-disable-next-line no-console
        console.error(jobError)
        return { isExist: false }
      }
      if (job) {
        return {
          isExist: false,
          deliveryStatus: job.status,
          completedCount: job.completedCount,
          totalCount: job.totalCount,
        }
      }
    }

    return { isExist: false }
  }
}
