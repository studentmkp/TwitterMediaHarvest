/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/**
 * The platform a media file comes from.
 * The values are written into filenames via the `{platform}` token
 * and saved in IndexedDB download records,
 * so renaming one breaks records that are already saved.
 */
const enum Platform {
  X = 'x',
  Threads = 'threads',
}

export default Platform
