/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import Aria2DownloadIsDispatched from '#domain/events/Aria2DownloadIsDispatched'
import type {
  DownloadMediaFileCommand,
  DownloadMediaFileUseCase,
} from '#domain/useCases/downloadMediaFile'
import type { TweetInfo } from '#domain/valueObjects/tweetInfo'
import type Platform from '#enums/platform'
import { makePostUrl } from '#helpers/postUrl'
import {
  Aria2DownloadMessage,
  type WebExtMessageErrorResponse,
  sendExternalMessage,
} from '#libs/webExtMessage'

export class Aria2DownloadMediaFile implements DownloadMediaFileUseCase {
  #isOk: boolean
  readonly events: IDomainEvent[]
  readonly targetTweet: TweetInfo

  constructor(
    targetTweet: TweetInfo,
    readonly platform: Platform
  ) {
    this.targetTweet = targetTweet
    this.#isOk = true
    this.events = []
  }

  get isOk() {
    return this.#isOk
  }

  /**
   * Aria2-Explorer may not answer at all, so only an error response or a
   * failed `sendMessage` (e.g. the extension is missing or disabled) counts
   * as a failed dispatch.
   *
   * @fires Aria2DownloadIsDispatched - When the download is handed to aria2.
   */
  async process(command: DownloadMediaFileCommand): Promise<void> {
    const payload = command.target.mapBy(props => ({
      filename: props.filename,
      url: props.url,
    }))
    const message = new Aria2DownloadMessage({
      ...payload,
      referrer: makePostUrl(this.platform, {
        postId: this.targetTweet.tweetId,
        username: this.targetTweet.screenName,
      }),
    })
    const isDispatched = await sendExternalMessage(message).then(
      response => !isErrorResponse(response),
      (error: unknown) => {
        // eslint-disable-next-line no-console
        console.error('Failed to dispatch the download to aria2', error)
        return false
      }
    )

    if (!isDispatched) {
      this.#isOk = false
      return
    }

    this.events.push(new Aria2DownloadIsDispatched())
  }
}

const isErrorResponse = (
  response: unknown
): response is WebExtMessageErrorResponse =>
  typeof response === 'object' &&
  response !== null &&
  'status' in response &&
  response.status === 'error'
