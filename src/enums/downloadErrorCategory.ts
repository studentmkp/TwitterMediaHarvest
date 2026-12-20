/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

export const enum DownloadErrorCategory {
  TransientNetwork = 'transient_network',
  UrlExpired = 'url_expired',
  UnrecoverableLocal = 'unrecoverable_local',
  UserCanceled = 'user_canceled',
  Unknown = 'unknown',
}
