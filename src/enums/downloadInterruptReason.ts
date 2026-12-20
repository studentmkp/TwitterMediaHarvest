/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/**
 * Why the browser interrupted a download.
 * Only the reasons the extension acts on are listed:
 * the browser sends many more.
 */
const enum DownloadInterruptReason {
  // User / browser lifecycle
  UserCanceled = 'USER_CANCELED',
  UserShutdown = 'USER_SHUTDOWN',
  Crash = 'CRASH',

  // Transient network / server failures
  NetworkFailed = 'NETWORK_FAILED',
  NetworkTimeout = 'NETWORK_TIMEOUT',
  NetworkDisconnected = 'NETWORK_DISCONNECTED',
  NetworkServerDown = 'NETWORK_SERVER_DOWN',
  NetworkInvalidRequest = 'NETWORK_INVALID_REQUEST',
  ServerFailed = 'SERVER_FAILED',
  ServerNoRange = 'SERVER_NO_RANGE',
  ServerCrossOriginRedirect = 'SERVER_CROSS_ORIGIN_REDIRECT',
  ServerContentLengthMismatch = 'SERVER_CONTENT_LENGTH_MISMATCH',

  // Auth / URL expiration
  ServerForbidden = 'SERVER_FORBIDDEN',
  ServerUnauthorized = 'SERVER_UNAUTHORIZED',
  ServerBadContent = 'SERVER_BAD_CONTENT',

  // Unrecoverable local / filesystem / security errors
  FileFailed = 'FILE_FAILED',
  FileAccessDenied = 'FILE_ACCESS_DENIED',
  FileNoSpace = 'FILE_NO_SPACE',
  FileNameTooLong = 'FILE_NAME_TOO_LONG',
  FileTooLarge = 'FILE_TOO_LARGE',
  FileVirusInfected = 'FILE_VIRUS_INFECTED',
  FileTransientError = 'FILE_TRANSIENT_ERROR',
  FileBlocked = 'FILE_BLOCKED',
  FileSecurityCheckFailed = 'FILE_SECURITY_CHECK_FAILED',
  FileTooShort = 'FILE_TOO_SHORT',
  FileHashMismatch = 'FILE_HASH_MISMATCH',
  FileSameAsSource = 'FILE_SAME_AS_SOURCE',

  // Internal synthetic reasons used by the delivery coordinator
  EmptyFile = 'EMPTY_FILE',
  OrphanedDownload = 'ORPHANED_DOWNLOAD',
}

export default DownloadInterruptReason
