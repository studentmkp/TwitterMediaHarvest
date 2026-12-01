/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { CaptureThreadsResponseMessage } from '#libs/webExtMessage'
import { CaptureThreadsResponseAndCache } from '../../applicationUseCases/captureThreadsResponseAndCache'
import type { InfraProvider } from '../../applicationUseCases/captureThreadsResponseAndCache'
import { type MessageContextHandler, makeErrorResponse } from '../messageRouter'

const captureThreadsResponseHandler = (
  infra: InfraProvider
): MessageContextHandler => {
  const useCase = new CaptureThreadsResponseAndCache(infra)

  return async ctx => {
    const { value: message, error } = CaptureThreadsResponseMessage.validate(
      ctx.message
    )
    if (error) return ctx.response(makeErrorResponse(error.message))

    const cacheError = await useCase.process(message.payload)

    return cacheError
      ? ctx.response(message.makeResponse(false, cacheError.message))
      : ctx.response(message.makeResponse(true))
  }
}

export default captureThreadsResponseHandler
