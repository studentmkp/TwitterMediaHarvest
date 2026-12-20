/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import TweetParsingFailed from '#domain/events/TweetParsingFailed'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import { getNotifier } from '#infra/browserNotifier'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { notifyTweetParsingFailed } from './notifyTweetParsingFailed'
import { i18n } from 'webextension-polyfill'

describe('notifyTweetParsingFailed', () => {
  afterEach(() => jest.restoreAllMocks())

  it('notifies user with tweet fetch error notification id when tweet parsing fails', async () => {
    jest.spyOn(i18n, 'getMessage').mockImplementation(msg => msg)
    const notifier = getNotifier()
    const notifySpy = jest
      .spyOn(notifier, 'notify')
      .mockResolvedValue('notif-id')
    const handler = notifyTweetParsingFailed(notifier)

    await handler(
      new TweetParsingFailed(
        new TweetInfo({ tweetId: '123456', screenName: 'alice' })
      ),
      new MockEventPublisher()
    )

    expect(notifySpy).toHaveBeenCalledTimes(1)
    expect(notifySpy).toHaveBeenCalledWith(
      'tweet_123456',
      expect.objectContaining({
        title: expect.any(String),
        message: expect.any(String),
      })
    )
  })
})
