/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { DeliveryJob, makeDeliveryAssetKey } from '#domain/entities/deliveryJob'
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import { DownloadErrorCategory } from '#enums/downloadErrorCategory'
import MediaType from '#enums/mediaType'
import Platform from '#enums/platform'
import { InMemoryDeliveryJobRepository } from '#mocks/repositories/deliveryJob'
import { MockDownloadHistoryRepository } from '#mocks/repositories/downloadHistory'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { CheckMediaTweetHasBeenDownloaded } from './checkMediaTweetHasBeenDownloaded'

describe('unit test for checking media tweet has been downloaded or not', () => {
  const historyRepo = new MockDownloadHistoryRepository()
  const deliveryJobRepo = new InMemoryDeliveryJobRepository()
  const useCase = new CheckMediaTweetHasBeenDownloaded({
    downloadHistoryRepo: historyRepo,
    deliveryJobRepo,
  })

  afterEach(() => {
    jest.restoreAllMocks()
    deliveryJobRepo.clear()
  })

  it('returns Completed when the tweet is in DownloadHistory', async () => {
    jest
      .spyOn(historyRepo, 'hasTweetId')
      .mockResolvedValue(toSuccessResult(true))

    const result = await useCase.process({ tweetId: '1' })
    expect(result).toEqual({
      isExist: true,
      deliveryStatus: DeliveryJobStatus.Completed,
    })
  })

  it('returns isExist: false when neither history nor deliveryJob exists', async () => {
    jest
      .spyOn(historyRepo, 'hasTweetId')
      .mockResolvedValue(toSuccessResult(false))

    const result = await useCase.process({ tweetId: '1' })
    expect(result).toEqual({ isExist: false })
  })

  it('returns deliveryJob status and counts when post has an unsettled DeliveryJob', async () => {
    jest
      .spyOn(historyRepo, 'hasTweetId')
      .mockResolvedValue(toSuccessResult(false))

    const job = DeliveryJob.create({
      platform: Platform.X,
      postId: '1',
      screenName: 'alice',
      items: [
        {
          assetKey: makeDeliveryAssetKey('image', 1),
          url: 'https://pbs.twimg.com/1.jpg',
          filename: '1.jpg',
        },
        {
          assetKey: makeDeliveryAssetKey('image', 2),
          url: 'https://pbs.twimg.com/2.jpg',
          filename: '2.jpg',
        },
      ],
      historyDraft: {
        platform: Platform.X,
        postId: '1',
        tweetUser: { userId: 'u1', displayName: 'Alice', screenName: 'alice' },
        mediaType: MediaType.Image,
        hashtags: [],
        tweetTime: new Date(),
      },
    })
    job.markAssetCompleted('image:1', 1024)
    job.markAssetFailed('image:2', {
      errorCategory: DownloadErrorCategory.TransientNetwork,
      errorReason: 'NETWORK_FAILED',
    })
    await deliveryJobRepo.save(job)

    const result = await useCase.process({ tweetId: '1' })
    expect(result).toEqual({
      isExist: false,
      deliveryStatus: DeliveryJobStatus.PartialFailed,
      completedCount: 1,
      totalCount: 2,
    })
  })

  it('returns isExist: false if some errors occured', async () => {
    jest
      .spyOn(historyRepo, 'hasTweetId')
      .mockResolvedValue(toErrorResult(new Error('some error')))
    jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const result = await useCase.process({ tweetId: '1' })
    expect(result).toEqual({ isExist: false })
  })
})
