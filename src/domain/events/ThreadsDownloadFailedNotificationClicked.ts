/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import ThreadsPostInteracted, {
  type ThreadsPostRef,
} from './ThreadsPostInteracted'

export default class ThreadsDownloadFailedNotificationClicked extends ThreadsPostInteracted {
  constructor(post: ThreadsPostRef) {
    super('notification:threadsDownloadFailed:self:clicked', post)
  }
}
