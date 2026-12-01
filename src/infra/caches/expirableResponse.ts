/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/**
 * Past TTL, or without a parseable timestamp (e.g. entries written before the
 * `Date` header was added).
 * @param ttl seconds
 */
export const isExpired = (
  response: Response,
  now: number,
  ttl: number
): boolean => {
  const cachedAt = Date.parse(response.headers.get('Date') ?? '')
  return Number.isNaN(cachedAt) || now - cachedAt > ttl * 1000
}

/**
 * @param ttl seconds
 */
export const makeJsonResponse = (payload: string, ttl: number) =>
  new Response(payload, {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': new TextEncoder()
        .encode(payload)
        .buffer.byteLength.toString(),
      'Cache-Control': `max-age=${ttl}`,
      Date: new Date().toUTCString(),
    },
  })
