/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import ThreadsPostInteracted, {
  type ThreadsPostRef,
} from './ThreadsPostInteracted'

/**
 * A Threads post could not be downloaded: nothing about it was cached, it had
 * no media, or the browser refused the download.
 */
export default class ThreadsDownloadFailed extends ThreadsPostInteracted {
  constructor(post: ThreadsPostRef) {
    super('threads:download:failed', post)
  }
}
