/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { IGraphQLContractRepository } from '#domain/repositories/graphqlContract'
import { GraphQLContract } from '#domain/valueObjects/graphqlContract'
import { CaptureGraphQLContractMessage } from '#libs/webExtMessage'
import { type MessageContextHandler, makeErrorResponse } from '../messageRouter'

type InfraProvider = {
  graphqlContractRepo: IGraphQLContractRepository
}

const captureGraphQLContractHandler = ({
  graphqlContractRepo,
}: InfraProvider): MessageContextHandler => {
  return async ctx => {
    const { value: message, error } = CaptureGraphQLContractMessage.validate(
      ctx.message
    )
    if (error) return ctx.response(makeErrorResponse(error.message))

    const { operationName, queryId, features, fieldToggles } = message.payload
    const saveError = await graphqlContractRepo.save(
      GraphQLContract.create({
        operationName,
        queryId,
        ...(features ? { features } : {}),
        ...(fieldToggles ? { fieldToggles } : {}),
        capturedAt: new Date(Date.now()),
      })
    )

    return saveError
      ? ctx.response(message.makeResponse(false, saveError.message))
      : ctx.response(message.makeResponse(true))
  }
}

export default captureGraphQLContractHandler
