/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/** Events between the Threads page script and the content script. */
export const enum ThreadsEvent {
  /** Carries JSON that may contain Threads posts. */
  Response = 'mh:threads-response',
}
