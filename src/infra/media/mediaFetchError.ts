/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

export type MediaFetchErrorParams = {
  message: string
  url: string
  httpStatus?: number
  isNetworkError: boolean
  cause?: unknown
}

export class MediaFetchError extends Error {
  override name = 'MediaFetchError'
  readonly url: string
  readonly httpStatus?: number
  readonly isNetworkError: boolean

  constructor(params: MediaFetchErrorParams) {
    super(
      params.message,
      params.cause !== undefined ? { cause: params.cause } : undefined
    )
    this.url = params.url
    this.httpStatus = params.httpStatus
    this.isNetworkError = params.isNetworkError
  }
}

export const isMediaFetchError = (error: unknown): error is MediaFetchError =>
  error instanceof MediaFetchError
