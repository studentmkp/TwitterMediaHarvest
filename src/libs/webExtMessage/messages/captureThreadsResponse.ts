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

type CaptureThreadsResponseMessagePayload = {
  /** JSON text that contains Threads posts. */
  body: string
}

const messageSchema: Joi.ObjectSchema<
  WebExtMessagePayloadObject<
    WebExtAction.CaptureThreadsResponse,
    CaptureThreadsResponseMessagePayload
  >
> = Joi.object({
  action: Joi.valid(WebExtAction.CaptureThreadsResponse).required(),
  payload: Joi.object({
    body: Joi.string().required(),
  }).required(),
})

export class CaptureThreadsResponseMessage implements WebExtMessage<
  WebExtAction.CaptureThreadsResponse,
  CaptureThreadsResponseMessagePayload
> {
  constructor(readonly payload: CaptureThreadsResponseMessagePayload) {}

  makeResponse(isOk: true): WebExtMessageResponse
  makeResponse(isOk: false, reason: string): WebExtMessageErrorResponse
  makeResponse(
    ...args: [true] | [false, string]
  ): WebExtMessageResponse | WebExtMessageErrorResponse {
    const [isOk, reason] = args
    return isOk ? { status: 'ok' } : { status: 'error', reason: reason }
  }

  toObject(): WebExtMessagePayloadObject<
    WebExtAction.CaptureThreadsResponse,
    CaptureThreadsResponseMessagePayload
  > {
    return {
      action: WebExtAction.CaptureThreadsResponse,
      payload: this.payload,
    }
  }

  static validate(message: unknown): Result<CaptureThreadsResponseMessage> {
    const { value, error } = messageSchema.validate(message)
    return error
      ? toErrorResult(error)
      : toSuccessResult(new CaptureThreadsResponseMessage(value.payload))
  }
}
