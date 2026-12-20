/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { DownloadErrorCategory } from '#enums/downloadErrorCategory'
import DownloadInterruptReason from '#enums/downloadInterruptReason'
import Platform from '#enums/platform'
import {
  DELIVERY_RETRY_POLICY,
  type DownloadFailureSignal,
  RetryDecisionAction,
  classifyDownloadError,
  decideRetryAction,
} from './errorTaxonomy'

describe('errorTaxonomy', () => {
  describe('classifyDownloadError', () => {
    it.each<{
      name: string
      signal: DownloadFailureSignal
      expectedCategory: DownloadErrorCategory
      expectedStatus?: number
    }>([
      {
        name: 'USER_CANCELED interrupt',
        signal: { interruptReason: DownloadInterruptReason.UserCanceled },
        expectedCategory: DownloadErrorCategory.UserCanceled,
      },
      {
        name: 'USER_SHUTDOWN interrupt',
        signal: { interruptReason: DownloadInterruptReason.UserShutdown },
        expectedCategory: DownloadErrorCategory.UserCanceled,
      },
      {
        name: 'FILE_NO_SPACE interrupt',
        signal: { interruptReason: DownloadInterruptReason.FileNoSpace },
        expectedCategory: DownloadErrorCategory.UnrecoverableLocal,
      },
      {
        name: 'FILE_ACCESS_DENIED interrupt',
        signal: { interruptReason: DownloadInterruptReason.FileAccessDenied },
        expectedCategory: DownloadErrorCategory.UnrecoverableLocal,
      },
      {
        name: 'FILE_NAME_TOO_LONG interrupt',
        signal: { interruptReason: DownloadInterruptReason.FileNameTooLong },
        expectedCategory: DownloadErrorCategory.UnrecoverableLocal,
      },
      {
        name: 'FILE_TOO_LARGE interrupt',
        signal: { interruptReason: DownloadInterruptReason.FileTooLarge },
        expectedCategory: DownloadErrorCategory.UnrecoverableLocal,
      },
      {
        name: 'FILE_VIRUS_INFECTED interrupt',
        signal: { interruptReason: DownloadInterruptReason.FileVirusInfected },
        expectedCategory: DownloadErrorCategory.UnrecoverableLocal,
      },
      {
        name: 'FILE_BLOCKED interrupt',
        signal: { interruptReason: DownloadInterruptReason.FileBlocked },
        expectedCategory: DownloadErrorCategory.UnrecoverableLocal,
      },
      {
        name: 'FILE_SECURITY_CHECK_FAILED interrupt',
        signal: {
          interruptReason: DownloadInterruptReason.FileSecurityCheckFailed,
        },
        expectedCategory: DownloadErrorCategory.UnrecoverableLocal,
      },
      {
        name: 'FILE_FAILED interrupt',
        signal: { interruptReason: DownloadInterruptReason.FileFailed },
        expectedCategory: DownloadErrorCategory.UnrecoverableLocal,
      },
      {
        name: 'SERVER_FORBIDDEN interrupt',
        signal: { interruptReason: DownloadInterruptReason.ServerForbidden },
        expectedCategory: DownloadErrorCategory.UrlExpired,
      },
      {
        name: 'SERVER_UNAUTHORIZED interrupt',
        signal: { interruptReason: DownloadInterruptReason.ServerUnauthorized },
        expectedCategory: DownloadErrorCategory.UrlExpired,
      },
      {
        name: 'SERVER_BAD_CONTENT interrupt',
        signal: { interruptReason: DownloadInterruptReason.ServerBadContent },
        expectedCategory: DownloadErrorCategory.UrlExpired,
      },
      {
        name: 'HTTP 401 status',
        signal: { httpStatus: 401 },
        expectedCategory: DownloadErrorCategory.UrlExpired,
        expectedStatus: 401,
      },
      {
        name: 'HTTP 403 status',
        signal: { httpStatus: 403 },
        expectedCategory: DownloadErrorCategory.UrlExpired,
        expectedStatus: 403,
      },
      {
        name: 'HTTP 404 status',
        signal: { httpStatus: 404 },
        expectedCategory: DownloadErrorCategory.UrlExpired,
        expectedStatus: 404,
      },
      {
        name: 'HTTP 410 status',
        signal: { httpStatus: 410 },
        expectedCategory: DownloadErrorCategory.UrlExpired,
        expectedStatus: 410,
      },
      {
        name: 'HTTP 408 status',
        signal: { httpStatus: 408 },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
        expectedStatus: 408,
      },
      {
        name: 'HTTP 429 status',
        signal: { httpStatus: 429 },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
        expectedStatus: 429,
      },
      {
        name: 'HTTP 500 status',
        signal: { httpStatus: 500 },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
        expectedStatus: 500,
      },
      {
        name: 'HTTP 502 status',
        signal: { httpStatus: 502 },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
        expectedStatus: 502,
      },
      {
        name: 'HTTP 503 status',
        signal: { httpStatus: 503 },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
        expectedStatus: 503,
      },
      {
        name: 'HTTP 504 status',
        signal: { httpStatus: 504 },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
        expectedStatus: 504,
      },
      {
        name: 'NETWORK_FAILED interrupt',
        signal: { interruptReason: DownloadInterruptReason.NetworkFailed },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
      },
      {
        name: 'NETWORK_TIMEOUT interrupt',
        signal: { interruptReason: DownloadInterruptReason.NetworkTimeout },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
      },
      {
        name: 'NETWORK_DISCONNECTED interrupt',
        signal: {
          interruptReason: DownloadInterruptReason.NetworkDisconnected,
        },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
      },
      {
        name: 'NETWORK_SERVER_DOWN interrupt',
        signal: { interruptReason: DownloadInterruptReason.NetworkServerDown },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
      },
      {
        name: 'SERVER_FAILED interrupt',
        signal: { interruptReason: DownloadInterruptReason.ServerFailed },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
      },
      {
        name: 'FILE_TRANSIENT_ERROR interrupt',
        signal: { interruptReason: DownloadInterruptReason.FileTransientError },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
      },
      {
        name: 'EMPTY_FILE synthetic reason',
        signal: { interruptReason: DownloadInterruptReason.EmptyFile },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
      },
      {
        name: 'network error flag',
        signal: { isNetworkError: true, errorMessage: 'TypeError: Failed' },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
      },
      {
        name: 'message containing HTTP 403',
        signal: { errorMessage: 'HTTP 403 fetching HLS playlist: https://a' },
        expectedCategory: DownloadErrorCategory.UrlExpired,
        expectedStatus: 403,
      },
      {
        name: 'message containing (503)',
        signal: { errorMessage: 'Failed to fetch media (503): https://a' },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
        expectedStatus: 503,
      },
      {
        name: 'message indicating fetch network failure',
        signal: { errorMessage: 'Failed to fetch' },
        expectedCategory: DownloadErrorCategory.TransientNetwork,
      },
      {
        name: 'message indicating invalid filename',
        signal: { errorMessage: 'Invalid filename' },
        expectedCategory: DownloadErrorCategory.UnrecoverableLocal,
      },
      {
        name: 'ORPHANED_DOWNLOAD synthetic reason',
        signal: { interruptReason: DownloadInterruptReason.OrphanedDownload },
        expectedCategory: DownloadErrorCategory.Unknown,
      },
      {
        name: 'unrecognized error signal',
        signal: { errorMessage: 'Something completely unexpected' },
        expectedCategory: DownloadErrorCategory.Unknown,
      },
    ])(
      'classifies $name as $expectedCategory',
      ({ signal, expectedCategory, expectedStatus }) => {
        const result = classifyDownloadError(signal)
        expect(result.category).toBe(expectedCategory)
        if (expectedStatus !== undefined) {
          expect(result.httpStatus).toBe(expectedStatus)
        }
      }
    )

    it('prioritizes UserCanceled over transient/http signals', () => {
      const result = classifyDownloadError({
        interruptReason: DownloadInterruptReason.UserCanceled,
        httpStatus: 503,
        isNetworkError: true,
      })
      expect(result.category).toBe(DownloadErrorCategory.UserCanceled)
    })
  })

  describe('decideRetryAction', () => {
    it.each<{
      name: string
      category: DownloadErrorCategory
      transientRetryCount: number
      urlRefreshCount: number
      platform: Platform
      expectedAction: RetryDecisionAction
      expectedDelayMs?: number
    }>([
      {
        name: 'transient retry 1 uses 2s backoff',
        category: DownloadErrorCategory.TransientNetwork,
        transientRetryCount: 0,
        urlRefreshCount: 0,
        platform: Platform.X,
        expectedAction: RetryDecisionAction.Backoff,
        expectedDelayMs: DELIVERY_RETRY_POLICY.transientBackoffMs[0],
      },
      {
        name: 'transient retry 2 uses 6s backoff',
        category: DownloadErrorCategory.TransientNetwork,
        transientRetryCount: 1,
        urlRefreshCount: 0,
        platform: Platform.X,
        expectedAction: RetryDecisionAction.Backoff,
        expectedDelayMs: DELIVERY_RETRY_POLICY.transientBackoffMs[1],
      },
      {
        name: 'transient retry 3 uses 18s backoff',
        category: DownloadErrorCategory.TransientNetwork,
        transientRetryCount: 2,
        urlRefreshCount: 0,
        platform: Platform.Threads,
        expectedAction: RetryDecisionAction.Backoff,
        expectedDelayMs: DELIVERY_RETRY_POLICY.transientBackoffMs[2],
      },
      {
        name: 'transient retry exhausted terminates',
        category: DownloadErrorCategory.TransientNetwork,
        transientRetryCount: 3,
        urlRefreshCount: 0,
        platform: Platform.X,
        expectedAction: RetryDecisionAction.FailTerminal,
      },
      {
        name: 'URL expired on X refreshes URL once',
        category: DownloadErrorCategory.UrlExpired,
        transientRetryCount: 0,
        urlRefreshCount: 0,
        platform: Platform.X,
        expectedAction: RetryDecisionAction.RefreshUrl,
      },
      {
        name: 'URL expired on X after refresh budget exhausted terminates',
        category: DownloadErrorCategory.UrlExpired,
        transientRetryCount: 0,
        urlRefreshCount: 1,
        platform: Platform.X,
        expectedAction: RetryDecisionAction.FailTerminal,
      },
      {
        name: 'URL expired on Threads terminates immediately',
        category: DownloadErrorCategory.UrlExpired,
        transientRetryCount: 0,
        urlRefreshCount: 0,
        platform: Platform.Threads,
        expectedAction: RetryDecisionAction.FailTerminal,
      },
      {
        name: 'unrecoverable local error terminates with 0 retries',
        category: DownloadErrorCategory.UnrecoverableLocal,
        transientRetryCount: 0,
        urlRefreshCount: 0,
        platform: Platform.X,
        expectedAction: RetryDecisionAction.FailTerminal,
      },
      {
        name: 'user canceled silently cancels',
        category: DownloadErrorCategory.UserCanceled,
        transientRetryCount: 0,
        urlRefreshCount: 0,
        platform: Platform.X,
        expectedAction: RetryDecisionAction.CancelSilent,
      },
      {
        name: 'unknown error terminates',
        category: DownloadErrorCategory.Unknown,
        transientRetryCount: 0,
        urlRefreshCount: 0,
        platform: Platform.X,
        expectedAction: RetryDecisionAction.FailTerminal,
      },
    ])(
      '$name',
      ({
        category,
        transientRetryCount,
        urlRefreshCount,
        platform,
        expectedAction,
        expectedDelayMs,
      }) => {
        const decision = decideRetryAction(
          { category, reason: 'TEST' },
          { transientRetryCount, urlRefreshCount },
          platform
        )
        expect(decision.action).toBe(expectedAction)
        if (decision.action === RetryDecisionAction.Backoff) {
          expect(decision.delayMs).toBe(expectedDelayMs)
        }
      }
    )
  })
})
