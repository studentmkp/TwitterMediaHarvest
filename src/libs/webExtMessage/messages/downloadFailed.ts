/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { toErrorResult, toSuccessResult } from '#utils/result'
import {
  WebExtAction,
  WebExtMessage,
  WebExtMessageErrorResponse,
  WebExtMessagePayloadObject,
  WebExtMessageResponse,
} from './base'
import Joi from 'joi'

type DownloadFailedMessagePayload = {
  tweetId: string
  /** Why the browser interrupted the download (e.g. `NETWORK_FAILED`). */
  reason: string
}

const messageSchema: Joi.ObjectSchema<
  WebExtMessagePayloadObject<
    WebExtAction.DownloadFailed,
    DownloadFailedMessagePayload
  >
> = Joi.object({
  action: Joi.valid(WebExtAction.DownloadFailed).required(),
  payload: Joi.object<DownloadFailedMessagePayload>({
    tweetId: Joi.string().required(),
    reason: Joi.string().required(),
  }).required(),
}).required()

/**
 * Sent by the service worker to the pages when the download of a tweet fails
 * after the page was answered that it started.
 */
export class DownloadFailedMessage implements WebExtMessage<
  WebExtAction.DownloadFailed,
  DownloadFailedMessagePayload
> {
  constructor(readonly payload: DownloadFailedMessagePayload) {}

  makeResponse(isOk: true): WebExtMessageResponse
  makeResponse(isOk: false, reason: string): WebExtMessageErrorResponse
  makeResponse(
    ...args: [true] | [false, string]
  ): WebExtMessageResponse | WebExtMessageErrorResponse {
    const [isOk, reason] = args
    return isOk ? { status: 'ok' } : { status: 'error', reason: reason }
  }

  static validate(message: unknown): Result<DownloadFailedMessage> {
    const { value, error } = messageSchema.validate(message)

    return error
      ? toErrorResult(error)
      : toSuccessResult(new DownloadFailedMessage(value.payload))
  }

  toObject(): WebExtMessagePayloadObject<
    WebExtAction.DownloadFailed,
    DownloadFailedMessagePayload
  > {
    return {
      action: WebExtAction.DownloadFailed,
      payload: this.payload,
    }
  }
}
