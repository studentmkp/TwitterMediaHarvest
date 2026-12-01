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

type DownloadThreadsMediaMessagePayload = {
  /** Post shortcode. */
  postId: string
  username: string
}

const messageSchema: Joi.ObjectSchema<
  WebExtMessagePayloadObject<
    WebExtAction.DownloadThreadsMedia,
    DownloadThreadsMediaMessagePayload
  >
> = Joi.object({
  action: Joi.valid(WebExtAction.DownloadThreadsMedia).required(),
  payload: Joi.object<DownloadThreadsMediaMessagePayload>({
    postId: Joi.string().required(),
    username: Joi.string().required(),
  }).required(),
})

export class DownloadThreadsMediaMessage implements WebExtMessage<
  WebExtAction.DownloadThreadsMedia,
  DownloadThreadsMediaMessagePayload
> {
  constructor(readonly payload: DownloadThreadsMediaMessagePayload) {}

  makeResponse(isOk: true): WebExtMessageResponse
  makeResponse(isOk: false, reason: string): WebExtMessageErrorResponse
  makeResponse(
    ...args: [true] | [false, string]
  ): WebExtMessageResponse | WebExtMessageErrorResponse {
    const [isOk, reason] = args
    return isOk ? { status: 'ok' } : { status: 'error', reason: reason }
  }

  toObject(): WebExtMessagePayloadObject<
    WebExtAction.DownloadThreadsMedia,
    DownloadThreadsMediaMessagePayload
  > {
    return { action: WebExtAction.DownloadThreadsMedia, payload: this.payload }
  }

  static validate(message: unknown): Result<DownloadThreadsMediaMessage> {
    const { value, error } = messageSchema.validate(message)
    return error
      ? toErrorResult(error)
      : toSuccessResult(new DownloadThreadsMediaMessage(value.payload))
  }
}
