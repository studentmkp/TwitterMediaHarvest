/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { DownloadErrorCategory } from '#enums/downloadErrorCategory'
import DownloadInterruptReason from '#enums/downloadInterruptReason'
import Platform from '#enums/platform'

export const DELIVERY_RETRY_POLICY = {
  transientMaxAttempts: 3,
  transientBackoffMs: [2_000, 6_000, 18_000] as const,
  urlRefreshMaxAttempts: 1,
} as const

export const enum RetryDecisionAction {
  Backoff = 'backoff',
  RefreshUrl = 'refresh_url',
  CancelSilent = 'cancel_silent',
  FailTerminal = 'fail_terminal',
}

export type DownloadFailureSignal = {
  interruptReason?: string
  httpStatus?: number
  isNetworkError?: boolean
  errorMessage?: string
}

export type ClassifiedDownloadError = {
  category: DownloadErrorCategory
  reason: string
  httpStatus?: number
}

export type RetryAttemptState = {
  transientRetryCount: number
  urlRefreshCount: number
}

export type RetryDecision =
  | { action: RetryDecisionAction.Backoff; delayMs: number }
  | { action: RetryDecisionAction.RefreshUrl }
  | { action: RetryDecisionAction.CancelSilent }
  | { action: RetryDecisionAction.FailTerminal }

const USER_CANCELED_REASONS = new Set<string>([
  DownloadInterruptReason.UserCanceled,
  DownloadInterruptReason.UserShutdown,
])

const UNRECOVERABLE_LOCAL_REASONS = new Set<string>([
  DownloadInterruptReason.FileFailed,
  DownloadInterruptReason.FileAccessDenied,
  DownloadInterruptReason.FileNoSpace,
  DownloadInterruptReason.FileNameTooLong,
  DownloadInterruptReason.FileTooLarge,
  DownloadInterruptReason.FileVirusInfected,
  DownloadInterruptReason.FileBlocked,
  DownloadInterruptReason.FileSecurityCheckFailed,
  DownloadInterruptReason.FileTooShort,
  DownloadInterruptReason.FileHashMismatch,
  DownloadInterruptReason.FileSameAsSource,
])

const URL_EXPIRED_REASONS = new Set<string>([
  DownloadInterruptReason.ServerForbidden,
  DownloadInterruptReason.ServerUnauthorized,
  DownloadInterruptReason.ServerBadContent,
])

const TRANSIENT_NETWORK_REASONS = new Set<string>([
  DownloadInterruptReason.NetworkFailed,
  DownloadInterruptReason.NetworkTimeout,
  DownloadInterruptReason.NetworkDisconnected,
  DownloadInterruptReason.NetworkServerDown,
  DownloadInterruptReason.NetworkInvalidRequest,
  DownloadInterruptReason.ServerFailed,
  DownloadInterruptReason.ServerNoRange,
  DownloadInterruptReason.ServerCrossOriginRedirect,
  DownloadInterruptReason.ServerContentLengthMismatch,
  DownloadInterruptReason.Crash,
  DownloadInterruptReason.FileTransientError,
  DownloadInterruptReason.EmptyFile,
])

const URL_EXPIRED_HTTP_STATUSES = new Set<number>([401, 403, 404, 410])

const isTransientHttpStatus = (status: number): boolean =>
  status === 408 || status === 429 || (status >= 500 && status < 600)

const extractHttpStatusFromMessage = (message: string): number | undefined => {
  const match = message.match(/(?:HTTP\s+|\()(\d{3})(?:\)|\b)/i)
  if (!match) return undefined
  const status = Number.parseInt(match[1], 10)
  return status >= 400 && status < 600 ? status : undefined
}

const USER_CANCELED_MESSAGE_PATTERN = /user[_\s-]*cancel|user[_\s-]*shutdown/i
const LOCAL_ERROR_MESSAGE_PATTERN =
  /no\s+space|disk\s+full|access\s+denied|permission\s+denied|file\s*name\s+too\s+long|invalid\s+file\s*name/i
const TRANSIENT_MESSAGE_PATTERN =
  /failed\s+to\s+fetch|network\s*error|err_network|err_connection|err_internet|timed?\s*out|timeout|econnreset|enetunreach|empty\s+hls\s+segment|empty\s+file|aborted/i

export const classifyDownloadError = (
  signal: DownloadFailureSignal
): ClassifiedDownloadError => {
  const normalizedReason = signal.interruptReason?.trim()
  const message = signal.errorMessage?.trim()
  const fallbackReason =
    normalizedReason ||
    (signal.httpStatus !== undefined
      ? `HTTP_${signal.httpStatus}`
      : undefined) ||
    message ||
    'unknown'

  if (normalizedReason) {
    if (USER_CANCELED_REASONS.has(normalizedReason)) {
      return {
        category: DownloadErrorCategory.UserCanceled,
        reason: normalizedReason,
      }
    }

    if (UNRECOVERABLE_LOCAL_REASONS.has(normalizedReason)) {
      return {
        category: DownloadErrorCategory.UnrecoverableLocal,
        reason: normalizedReason,
      }
    }

    if (URL_EXPIRED_REASONS.has(normalizedReason)) {
      return {
        category: DownloadErrorCategory.UrlExpired,
        reason: normalizedReason,
        ...(signal.httpStatus !== undefined
          ? { httpStatus: signal.httpStatus }
          : {}),
      }
    }

    if (TRANSIENT_NETWORK_REASONS.has(normalizedReason)) {
      return {
        category: DownloadErrorCategory.TransientNetwork,
        reason: normalizedReason,
        ...(signal.httpStatus !== undefined
          ? { httpStatus: signal.httpStatus }
          : {}),
      }
    }
  }

  if (signal.httpStatus !== undefined) {
    if (URL_EXPIRED_HTTP_STATUSES.has(signal.httpStatus)) {
      return {
        category: DownloadErrorCategory.UrlExpired,
        reason: fallbackReason,
        httpStatus: signal.httpStatus,
      }
    }

    if (isTransientHttpStatus(signal.httpStatus)) {
      return {
        category: DownloadErrorCategory.TransientNetwork,
        reason: fallbackReason,
        httpStatus: signal.httpStatus,
      }
    }
  }

  if (signal.isNetworkError) {
    return {
      category: DownloadErrorCategory.TransientNetwork,
      reason: fallbackReason,
    }
  }

  if (message) {
    if (USER_CANCELED_MESSAGE_PATTERN.test(message)) {
      return {
        category: DownloadErrorCategory.UserCanceled,
        reason: fallbackReason,
      }
    }

    if (LOCAL_ERROR_MESSAGE_PATTERN.test(message)) {
      return {
        category: DownloadErrorCategory.UnrecoverableLocal,
        reason: fallbackReason,
      }
    }

    const messageStatus = extractHttpStatusFromMessage(message)
    if (messageStatus !== undefined) {
      if (URL_EXPIRED_HTTP_STATUSES.has(messageStatus)) {
        return {
          category: DownloadErrorCategory.UrlExpired,
          reason: fallbackReason,
          httpStatus: messageStatus,
        }
      }
      if (isTransientHttpStatus(messageStatus)) {
        return {
          category: DownloadErrorCategory.TransientNetwork,
          reason: fallbackReason,
          httpStatus: messageStatus,
        }
      }
    }

    if (TRANSIENT_MESSAGE_PATTERN.test(message)) {
      return {
        category: DownloadErrorCategory.TransientNetwork,
        reason: fallbackReason,
      }
    }
  }

  return {
    category: DownloadErrorCategory.Unknown,
    reason: fallbackReason,
    ...(signal.httpStatus !== undefined
      ? { httpStatus: signal.httpStatus }
      : {}),
  }
}

export const decideRetryAction = (
  classified: ClassifiedDownloadError,
  attempts: RetryAttemptState,
  platform: Platform
): RetryDecision => {
  switch (classified.category) {
    case DownloadErrorCategory.UserCanceled:
      return { action: RetryDecisionAction.CancelSilent }

    case DownloadErrorCategory.UnrecoverableLocal:
      return { action: RetryDecisionAction.FailTerminal }

    case DownloadErrorCategory.UrlExpired:
      if (
        platform === Platform.X &&
        attempts.urlRefreshCount < DELIVERY_RETRY_POLICY.urlRefreshMaxAttempts
      ) {
        return { action: RetryDecisionAction.RefreshUrl }
      }
      return { action: RetryDecisionAction.FailTerminal }

    case DownloadErrorCategory.TransientNetwork: {
      if (
        attempts.transientRetryCount <
        DELIVERY_RETRY_POLICY.transientMaxAttempts
      ) {
        const delayMs =
          DELIVERY_RETRY_POLICY.transientBackoffMs[
            attempts.transientRetryCount
          ] ??
          DELIVERY_RETRY_POLICY.transientBackoffMs[
            DELIVERY_RETRY_POLICY.transientBackoffMs.length - 1
          ]
        return { action: RetryDecisionAction.Backoff, delayMs }
      }
      return { action: RetryDecisionAction.FailTerminal }
    }

    case DownloadErrorCategory.Unknown:
    default:
      return { action: RetryDecisionAction.FailTerminal }
  }
}
