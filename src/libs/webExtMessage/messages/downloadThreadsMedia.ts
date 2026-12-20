/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { DeliveryJobStatus } from '#enums/deliveryStatus'
import { toErrorResult, toSuccessResult } from '#utils/result'
import {
  WebExtAction,
  WebExtMessage,
  WebExtMessageErrorResponse,
  WebExtMessagePayloadObject,
  WebExtMessagePayloadResponse,
} from './base'
import Joi from 'joi'

type DownloadThreadsMediaMessagePayload = {
  /** Post shortcode. */
  postId: string
  username: string
}

export type DownloadThreadsMediaResponsePayload = {
  deliveryStatus?: DeliveryJobStatus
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
  DownloadThreadsMediaMessagePayload,
  DownloadThreadsMediaResponsePayload
> {
  constructor(readonly payload: DownloadThreadsMediaMessagePayload) {}

  makeResponse(
    isOk: true,
    payload?: DownloadThreadsMediaResponsePayload
  ): WebExtMessagePayloadResponse<DownloadThreadsMediaResponsePayload>
  makeResponse(isOk: false, reason: string): WebExtMessageErrorResponse
  makeResponse(
    ...args: [true, DownloadThreadsMediaResponsePayload?] | [false, string]
  ):
    | WebExtMessagePayloadResponse<DownloadThreadsMediaResponsePayload>
    | WebExtMessageErrorResponse {
    const [isOk, payloadOrReason] = args
    return isOk
      ? { status: 'ok', payload: payloadOrReason ?? {} }
      : { status: 'error', reason: payloadOrReason }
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
