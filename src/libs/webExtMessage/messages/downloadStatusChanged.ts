/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import Platform from '#enums/platform'
import { toErrorResult, toSuccessResult } from '#utils/result'
import {
  WebExtAction,
  WebExtMessage,
  WebExtMessageErrorResponse,
  WebExtMessagePayloadObject,
  WebExtMessageResponse,
} from './base'
import Joi from 'joi'

export type DownloadStatusChangedMessagePayload = {
  platform: Platform
  postId: string
  status: DeliveryJobStatus
  completedCount: number
  totalCount: number
  reason?: string
}

const messageSchema: Joi.ObjectSchema<
  WebExtMessagePayloadObject<
    WebExtAction.DownloadStatusChanged,
    DownloadStatusChangedMessagePayload
  >
> = Joi.object({
  action: Joi.valid(WebExtAction.DownloadStatusChanged).required(),
  payload: Joi.object<DownloadStatusChangedMessagePayload>({
    platform: Joi.valid(Platform.X, Platform.Threads).required(),
    postId: Joi.string().required(),
    status: Joi.valid(
      DeliveryJobStatus.Queued,
      DeliveryJobStatus.Downloading,
      DeliveryJobStatus.Completed,
      DeliveryJobStatus.PartialFailed,
      DeliveryJobStatus.Failed
    ).required(),
    completedCount: Joi.number().integer().min(0).required(),
    totalCount: Joi.number().integer().min(0).required(),
    reason: Joi.string().optional(),
  }).required(),
}).required()

/**
 * Sent by the service worker to open X / Threads tabs when a post's end-to-end
 * delivery status changes (e.g. Completed, PartialFailed, Failed, Downloading).
 */
export class DownloadStatusChangedMessage implements WebExtMessage<
  WebExtAction.DownloadStatusChanged,
  DownloadStatusChangedMessagePayload
> {
  constructor(readonly payload: DownloadStatusChangedMessagePayload) {}

  makeResponse(isOk: true): WebExtMessageResponse
  makeResponse(isOk: false, reason: string): WebExtMessageErrorResponse
  makeResponse(
    ...args: [true] | [false, string]
  ): WebExtMessageResponse | WebExtMessageErrorResponse {
    const [isOk, reason] = args
    return isOk ? { status: 'ok' } : { status: 'error', reason }
  }

  static validate(message: unknown): Result<DownloadStatusChangedMessage> {
    const { value, error } = messageSchema.validate(message)
    return error
      ? toErrorResult(error)
      : toSuccessResult(new DownloadStatusChangedMessage(value.payload))
  }

  toObject(): WebExtMessagePayloadObject<
    WebExtAction.DownloadStatusChanged,
    DownloadStatusChangedMessagePayload
  > {
    return {
      action: WebExtAction.DownloadStatusChanged,
      payload: this.payload,
    }
  }
}
