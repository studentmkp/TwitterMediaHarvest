/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { DownloadThreadsMediaMessage } from '#libs/webExtMessage'
import {
  DownloadThreadsMedia,
  type InfraProvider,
} from '../../applicationUseCases/downloadThreadsMedia'
import { type MessageContextHandler, makeErrorResponse } from '../messageRouter'

const downloadThreadsMediaHandler = (
  infra: InfraProvider
): MessageContextHandler => {
  const useCase = new DownloadThreadsMedia(infra)

  return async ctx => {
    const { value: message, error } = DownloadThreadsMediaMessage.validate(
      ctx.message
    )
    if (error) return ctx.response(makeErrorResponse(error.message))

    const { isOk, deliveryStatus } = await useCase.process(message.payload)

    return ctx.response(
      isOk
        ? message.makeResponse(true, { deliveryStatus })
        : message.makeResponse(false, 'Failed to complete download task.')
    )
  }
}

export default downloadThreadsMediaHandler
