/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DomainEventHandler } from '#domain/eventPublisher'
import type { IDownloadRecordRepository } from '#domain/repositories/downloadRecord'

/**
 * Removes the download record of a download interrupted for one of the given
 * reasons: those are not reported as failures, so no notification is left to
 * clean the record up when it closes.
 *
 * CAUTION: this handler will remove the download record.
 */
export const cleanDownloadRecordOnReason =
  (
    downloadRecordRepo: IDownloadRecordRepository,
    reasons: ReadonlyArray<string>
  ): DomainEventHandler<DownloadInterruptedEvent> =>
  async event => {
    if (!reasons.includes(event.reason)) return
    await downloadRecordRepo.removeById(event.downloadId)
  }
