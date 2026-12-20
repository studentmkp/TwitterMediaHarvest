/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import BrowserDownloadDispatchFailed from '#domain/events/BrowserDownloadDispatchFailed'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import Platform from '#enums/platform'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { handleBrowserDispatchFailed } from './handleBrowserDispatchFailed'

describe('handleBrowserDispatchFailed', () => {
  it('delegates browser dispatch failure event to DeliveryCoordinator', async () => {
    const onDispatchFailed = jest.fn(async () => true)
    const handler = handleBrowserDispatchFailed({ onDispatchFailed })
    const event = new BrowserDownloadDispatchFailed({
      reason: new Error('HTTP 403'),
      tweetInfo: new TweetInfo({ tweetId: '123', screenName: 'alice' }),
      jobId: '123',
      assetKey: 'image:1',
      platform: Platform.X,
      httpStatus: 403,
      isNetworkError: false,
    })

    await handler(event, new MockEventPublisher())

    expect(onDispatchFailed).toHaveBeenCalledTimes(1)
    expect(onDispatchFailed).toHaveBeenCalledWith(event)
  })
})
