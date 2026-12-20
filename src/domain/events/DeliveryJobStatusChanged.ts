/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DeliveryJobStatus } from '#enums/deliveryStatus'
import type { DownloadErrorCategory } from '#enums/downloadErrorCategory'
import type Platform from '#enums/platform'
import { DomainEvent } from './base'

export type DeliveryJobStatusChangedParams = {
  jobId: string
  platform: Platform
  postId: string
  screenName: string
  status: DeliveryJobStatus
  completedCount: number
  totalCount: number
  failedCount: number
  lastErrorCategory?: DownloadErrorCategory
  lastErrorReason?: string
  lastDownloadId?: number
  silent?: boolean
}

export default class DeliveryJobStatusChanged
  extends DomainEvent
  implements DeliveryJobStatusChangedEvent
{
  readonly jobId: string
  readonly platform: Platform
  readonly postId: string
  readonly screenName: string
  readonly status: DeliveryJobStatus
  readonly completedCount: number
  readonly totalCount: number
  readonly failedCount: number
  readonly lastErrorCategory?: DownloadErrorCategory
  readonly lastErrorReason?: string
  readonly lastDownloadId?: number
  readonly silent?: boolean

  constructor(params: DeliveryJobStatusChangedParams) {
    super('delivery:job:status-changed')
    this.jobId = params.jobId
    this.platform = params.platform
    this.postId = params.postId
    this.screenName = params.screenName
    this.status = params.status
    this.completedCount = params.completedCount
    this.totalCount = params.totalCount
    this.failedCount = params.failedCount
    this.lastErrorCategory = params.lastErrorCategory
    this.lastErrorReason = params.lastErrorReason
    this.lastDownloadId = params.lastDownloadId
    this.silent = params.silent
  }
}
