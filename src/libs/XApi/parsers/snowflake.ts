/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/** Tweet ids are Snowflakes: the top 41 bits are ms since X's epoch. */
const X_EPOCH_MS = 1288834974657n

/**
 * Derive creation timestamp from a Twitter/X Snowflake ID.
 * Floored to the second, matching `created_at_ms` from other endpoints.
 */
export const createdAtFromTweetId = (id: string): Date => {
  if (!/^\d+$/.test(id)) return new Date(0)
  return new Date(
    Math.floor(Number((BigInt(id) >> 22n) + X_EPOCH_MS) / 1000) * 1000
  )
}
