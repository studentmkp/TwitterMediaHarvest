/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type Platform from '#enums/platform'

/**
 * A media file that can be named by {@link FilenameSetting}, regardless of
 * which platform it comes from.
 */
export interface NamableMediaFile {
  /** The author's handle. (X: screen name) */
  readonly account: string
  /** The author's stable id. (X: user id) */
  readonly accountId: string
  /** The post's id. (X: tweet id) */
  readonly postId: string
  /** Position of the media in the post. Start from 1. */
  readonly serial: number
  readonly hash: string
  /**
   * Start with '.'
   * @example `.jpg`, `.png`, `.mp4`
   */
  readonly ext: string
  /** When the post was published. */
  readonly createdAt: Date
  readonly platform: Platform
}
