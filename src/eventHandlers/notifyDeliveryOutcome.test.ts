/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import DeliveryJobStatusChanged from '#domain/events/DeliveryJobStatusChanged'
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import { DownloadErrorCategory } from '#enums/downloadErrorCategory'
import DownloadInterruptReason from '#enums/downloadInterruptReason'
import Platform from '#enums/platform'
import { getNotifier } from '#infra/browserNotifier'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { notifyDeliveryOutcome } from './notifyDeliveryOutcome'
import { i18n } from 'webextension-polyfill'

describe('notifyDeliveryOutcome', () => {
  afterEach(() => jest.restoreAllMocks())
  it.each([
    {
      name: 'ignores Completed status',
      event: new DeliveryJobStatusChanged({
        jobId: '100',
        platform: Platform.X,
        postId: '100',
        screenName: 'alice',
        status: DeliveryJobStatus.Completed,
        completedCount: 2,
        totalCount: 2,
        failedCount: 0,
      }),
      expectedCalls: 0,
    },
    {
      name: 'ignores silent failure (e.g. user canceled)',
      event: new DeliveryJobStatusChanged({
        jobId: '100',
        platform: Platform.X,
        postId: '100',
        screenName: 'alice',
        status: DeliveryJobStatus.Failed,
        completedCount: 0,
        totalCount: 1,
        failedCount: 0,
        silent: true,
      }),
      expectedCalls: 0,
    },
    {
      name: 'notifies PartialFailed on X with download notification id',
      event: new DeliveryJobStatusChanged({
        jobId: '100',
        platform: Platform.X,
        postId: '100',
        screenName: 'alice',
        status: DeliveryJobStatus.PartialFailed,
        completedCount: 3,
        totalCount: 4,
        failedCount: 1,
        lastDownloadId: 42,
        lastErrorCategory: DownloadErrorCategory.TransientNetwork,
        lastErrorReason: DownloadInterruptReason.NetworkFailed,
      }),
      expectedCalls: 1,
      expectedId: 'download_42',
    },
    {
      name: 'notifies unrecoverable local error on X without Retry button',
      event: new DeliveryJobStatusChanged({
        jobId: '100',
        platform: Platform.X,
        postId: '100',
        screenName: 'alice',
        status: DeliveryJobStatus.Failed,
        completedCount: 0,
        totalCount: 1,
        failedCount: 1,
        lastDownloadId: 43,
        lastErrorCategory: DownloadErrorCategory.UnrecoverableLocal,
        lastErrorReason: DownloadInterruptReason.FileNoSpace,
      }),
      expectedCalls: 1,
      expectedId: 'tweet_100',
    },
    {
      name: 'notifies failure on Threads with threads notification id',
      event: new DeliveryJobStatusChanged({
        jobId: 'threads:C8abc',
        platform: Platform.Threads,
        postId: 'C8abc',
        screenName: 'zuck',
        status: DeliveryJobStatus.Failed,
        completedCount: 0,
        totalCount: 1,
        failedCount: 1,
        lastErrorCategory: DownloadErrorCategory.UrlExpired,
        lastErrorReason: DownloadInterruptReason.ServerForbidden,
      }),
      expectedCalls: 1,
      expectedId: 'threads_C8abc@zuck',
    },
  ])('$name', async ({ event, expectedCalls, expectedId }) => {
    jest.spyOn(i18n, 'getMessage').mockImplementation(msg => msg)
    const notifier = getNotifier()
    const notifySpy = jest
      .spyOn(notifier, 'notify')
      .mockResolvedValue('notif-id')

    await notifyDeliveryOutcome(notifier)(event, new MockEventPublisher())

    expect(notifySpy).toHaveBeenCalledTimes(expectedCalls)
    if (expectedId) {
      expect(notifySpy.mock.calls[0][0]).toBe(expectedId)
    }
  })
})
