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
  UserCanceled = 'USER_CANCELED',
}

export default DownloadInterruptReason
