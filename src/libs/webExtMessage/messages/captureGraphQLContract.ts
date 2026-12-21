/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import {
  GraphQLContractSource,
  type GraphQLOperation,
  TRACKED_GRAPHQL_OPERATIONS,
} from '#enums/graphqlOperation'
import { toErrorResult, toSuccessResult } from '#utils/result'
import {
  WebExtAction,
  type WebExtMessage,
  type WebExtMessageErrorResponse,
  type WebExtMessagePayloadObject,
  type WebExtMessageResponse,
} from './base'
import Joi from 'joi'

export type CaptureGraphQLContractMessagePayload = {
  operationName: GraphQLOperation
  queryId: string
  features?: Record<string, boolean>
  fieldToggles?: Record<string, boolean>
  source: GraphQLContractSource
}

const booleanMapSchema = Joi.object().pattern(
  Joi.string(),
  Joi.boolean().strict()
)

const messageSchema: Joi.ObjectSchema<
  WebExtMessagePayloadObject<
    WebExtAction.CaptureGraphQLContract,
    CaptureGraphQLContractMessagePayload
  >
> = Joi.object({
  action: Joi.valid(WebExtAction.CaptureGraphQLContract).required(),
  payload: Joi.object<CaptureGraphQLContractMessagePayload>({
    operationName: Joi.string()
      .valid(...TRACKED_GRAPHQL_OPERATIONS)
      .required(),
    queryId: Joi.string().min(1).required(),
    features: booleanMapSchema.optional(),
    fieldToggles: booleanMapSchema.optional(),
    source: Joi.string()
      .valid(GraphQLContractSource.Network, GraphQLContractSource.Webpack)
      .required(),
  }).required(),
})

export class CaptureGraphQLContractMessage implements WebExtMessage<
  WebExtAction.CaptureGraphQLContract,
  CaptureGraphQLContractMessagePayload
> {
  constructor(readonly payload: CaptureGraphQLContractMessagePayload) {}

  makeResponse(isOk: true): WebExtMessageResponse
  makeResponse(isOk: false, reason: string): WebExtMessageErrorResponse
  makeResponse(
    ...args: [true] | [false, string]
  ): WebExtMessageResponse | WebExtMessageErrorResponse {
    const [isOk, reason] = args
    return isOk ? { status: 'ok' } : { status: 'error', reason }
  }

  toObject(): WebExtMessagePayloadObject<
    WebExtAction.CaptureGraphQLContract,
    CaptureGraphQLContractMessagePayload
  > {
    return {
      action: WebExtAction.CaptureGraphQLContract,
      payload: this.payload,
    }
  }

  static validate(message: unknown): Result<CaptureGraphQLContractMessage> {
    const { value, error } = messageSchema.validate(message)
    return error
      ? toErrorResult(error)
      : toSuccessResult(new CaptureGraphQLContractMessage(value.payload))
  }
}
