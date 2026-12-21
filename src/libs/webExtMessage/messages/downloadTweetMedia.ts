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

export type DomFallbackImagePayload = {
  url: string
  altText?: string
}

export type DomFallbackTweetPayload = {
  images: DomFallbackImagePayload[]
  displayName?: string
  content?: string
  createdAt?: number
  hasVideo?: boolean
}

type DownloadTweetMediaMessagePayload = {
  tweetId: string
  screenName: string
  domFallback?: DomFallbackTweetPayload
}

export type DownloadTweetMediaResponsePayload = {
  deliveryStatus?: DeliveryJobStatus
}

const domFallbackSchema: Joi.ObjectSchema<DomFallbackTweetPayload> = Joi.object(
  {
    images: Joi.array()
      .items(
        Joi.object<DomFallbackImagePayload>({
          url: Joi.string().uri().required(),
          altText: Joi.string().allow('').optional(),
        })
      )
      .required(),
    displayName: Joi.string().allow('').optional(),
    content: Joi.string().allow('').optional(),
    createdAt: Joi.number().optional(),
    hasVideo: Joi.boolean().optional(),
  }
)

const payloadSchema: Joi.ObjectSchema<
  WebExtMessagePayloadObject<
    WebExtAction.DownloadMedia,
    DownloadTweetMediaMessagePayload
  >
> = Joi.object({
  action: Joi.valid(WebExtAction.DownloadMedia),
  payload: Joi.object<DownloadTweetMediaMessagePayload>({
    tweetId: Joi.string().required(),
    screenName: Joi.string().required(),
    domFallback: domFallbackSchema.optional(),
  }).required(),
})

export class DownloadTweetMediaMessage implements WebExtMessage<
  WebExtAction.DownloadMedia,
  DownloadTweetMediaMessagePayload,
  DownloadTweetMediaResponsePayload
> {
  constructor(readonly payload: DownloadTweetMediaMessagePayload) {}

  makeResponse(
    isOk: true,
    payload?: DownloadTweetMediaResponsePayload
  ): WebExtMessagePayloadResponse<DownloadTweetMediaResponsePayload>
  makeResponse(isOk: false, reason: string): WebExtMessageErrorResponse
  makeResponse(
    ...args: [true, DownloadTweetMediaResponsePayload?] | [false, string]
  ):
    | WebExtMessagePayloadResponse<DownloadTweetMediaResponsePayload>
    | WebExtMessageErrorResponse {
    const [isOk, payloadOrReason] = args
    return isOk
      ? { status: 'ok', payload: payloadOrReason ?? {} }
      : { status: 'error', reason: payloadOrReason }
  }

  static validate(message: unknown): Result<DownloadTweetMediaMessage> {
    const { value, error } = payloadSchema.validate(message)

    return error
      ? toErrorResult(error)
      : toSuccessResult(new DownloadTweetMediaMessage(value.payload))
  }

  toObject(): WebExtMessagePayloadObject<
    WebExtAction.DownloadMedia,
    DownloadTweetMediaMessagePayload
  > {
    return {
      action: WebExtAction.DownloadMedia,
      payload: this.payload,
    }
  }
}
