/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

export const enum DeliveryJobStatus {
  Queued = 'queued',
  Downloading = 'downloading',
  Completed = 'completed',
  PartialFailed = 'partial_failed',
  Failed = 'failed',
}

export const enum MediaFileDeliveryStatus {
  Queued = 'queued',
  Downloading = 'downloading',
  Retrying = 'retrying',
  Completed = 'completed',
  Failed = 'failed',
  Canceled = 'canceled',
}
