/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import {
  DeliveryJobStatus,
  MediaFileDeliveryStatus,
} from '#enums/deliveryStatus'
import { DownloadErrorCategory } from '#enums/downloadErrorCategory'
import MediaType from '#enums/mediaType'
import Platform from '#enums/platform'
import { DeliveryJob, DeliveryJobId, makeDeliveryAssetKey } from './deliveryJob'

const createJob = (assetCount = 2, platform: Platform = Platform.X) =>
  DeliveryJob.create({
    platform,
    postId: platform === Platform.X ? '12345' : 'C8abcXYZ',
    screenName: 'alice',
    items: Array.from({ length: assetCount }, (_, idx) => ({
      assetKey: makeDeliveryAssetKey('image', idx + 1),
      url: `https://pbs.twimg.com/media/${idx + 1}.jpg`,
      filename: `alice_12345_${idx + 1}.jpg`,
      mediaType: 'image',
    })),
    historyDraft: {
      platform,
      postId: platform === Platform.X ? '12345' : 'C8abcXYZ',
      tweetUser: {
        userId: 'u1',
        displayName: 'Alice',
        screenName: 'alice',
      },
      mediaType: MediaType.Image,
      hashtags: ['art'],
      thumbnail: 'https://pbs.twimg.com/media/1.jpg?name=thumb',
      tweetTime: new Date('2026-01-01T00:00:00Z'),
    },
    now: new Date('2026-01-02T00:00:00Z'),
  })

describe('DeliveryJob', () => {
  it.each([
    {
      name: 'X keeps bare post id',
      platform: Platform.X,
      postId: '12345',
      expected: '12345',
    },
    {
      name: 'Threads prefixes post id',
      platform: Platform.Threads,
      postId: 'C8abcXYZ',
      expected: 'threads:C8abcXYZ',
    },
  ])('DeliveryJobId.fromPost: $name', ({ platform, postId, expected }) => {
    expect(DeliveryJobId.fromPost(platform, postId).value).toBe(expected)
  })

  it.each<{
    name: string
    apply: (job: DeliveryJob) => void
    expectedStatus: DeliveryJobStatus
    expectedCompleted: number
    expectedFailed: number
  }>([
    {
      name: 'initial state is Queued',
      apply: () => undefined,
      expectedStatus: DeliveryJobStatus.Queued,
      expectedCompleted: 0,
      expectedFailed: 0,
    },
    {
      name: 'one downloading asset transitions job to Downloading',
      apply: job => {
        job.markAssetDownloading('image:1', 101)
      },
      expectedStatus: DeliveryJobStatus.Downloading,
      expectedCompleted: 0,
      expectedFailed: 0,
    },
    {
      name: 'one completed and one still queued stays Downloading',
      apply: job => {
        job.markAssetCompleted('image:1', 1024)
      },
      expectedStatus: DeliveryJobStatus.Downloading,
      expectedCompleted: 1,
      expectedFailed: 0,
    },
    {
      name: 'one completed and one retrying stays Downloading',
      apply: job => {
        job.markAssetCompleted('image:1', 1024)
        job.markAssetRetrying('image:2', {
          nextRetryAt: Date.now() + 2000,
          errorCategory: DownloadErrorCategory.TransientNetwork,
          errorReason: 'NETWORK_TIMEOUT',
          incrementTransientRetry: true,
        })
      },
      expectedStatus: DeliveryJobStatus.Downloading,
      expectedCompleted: 1,
      expectedFailed: 0,
    },
    {
      name: 'all completed transitions job to Completed',
      apply: job => {
        job.markAssetCompleted('image:1', 1024)
        job.markAssetCompleted('image:2', 2048)
      },
      expectedStatus: DeliveryJobStatus.Completed,
      expectedCompleted: 2,
      expectedFailed: 0,
    },
    {
      name: 'some completed and rest failed transitions job to PartialFailed',
      apply: job => {
        job.markAssetCompleted('image:1', 1024)
        job.markAssetFailed('image:2', {
          errorCategory: DownloadErrorCategory.TransientNetwork,
          errorReason: 'NETWORK_FAILED',
        })
      },
      expectedStatus: DeliveryJobStatus.PartialFailed,
      expectedCompleted: 1,
      expectedFailed: 1,
    },
    {
      name: 'zero completed and all failed transitions job to Failed',
      apply: job => {
        job.markAssetFailed('image:1', {
          errorCategory: DownloadErrorCategory.UnrecoverableLocal,
          errorReason: 'FILE_NO_SPACE',
        })
        job.markAssetFailed('image:2', {
          errorCategory: DownloadErrorCategory.UnrecoverableLocal,
          errorReason: 'FILE_NO_SPACE',
        })
      },
      expectedStatus: DeliveryJobStatus.Failed,
      expectedCompleted: 0,
      expectedFailed: 2,
    },
    {
      name: 'one completed and one canceled transitions job to PartialFailed',
      apply: job => {
        job.markAssetCompleted('image:1', 1024)
        job.markAssetCanceled('image:2')
      },
      expectedStatus: DeliveryJobStatus.PartialFailed,
      expectedCompleted: 1,
      expectedFailed: 0,
    },
    {
      name: 'all canceled transitions job to Failed',
      apply: job => {
        job.markAssetCanceled('image:1')
        job.markAssetCanceled('image:2')
      },
      expectedStatus: DeliveryJobStatus.Failed,
      expectedCompleted: 0,
      expectedFailed: 0,
    },
  ])(
    'state transition: $name',
    ({ apply, expectedStatus, expectedCompleted, expectedFailed }) => {
      const job = createJob(2)
      apply(job)
      expect(job.status).toBe(expectedStatus)
      expect(job.completedCount).toBe(expectedCompleted)
      expect(job.failedCount).toBe(expectedFailed)
    }
  )

  it.each([
    { name: 'zero bytes', fileSize: 0 },
    { name: 'negative size', fileSize: -1 },
    { name: 'NaN', fileSize: Number.NaN },
  ])('rejects markAssetCompleted when fileSize is $name', ({ fileSize }) => {
    const job = createJob(1)
    job.markAssetDownloading('image:1', 101)

    const accepted = job.markAssetCompleted('image:1', fileSize)

    expect(accepted).toBe(false)
    expect(job.getAsset('image:1')?.status).toBe(
      MediaFileDeliveryStatus.Downloading
    )
    expect(job.status).toBe(DeliveryJobStatus.Downloading)
  })

  it('prepareRetryFailedAssets resets only non-completed assets and applies refreshed URLs', () => {
    const job = createJob(4)
    job.markAssetCompleted('image:1', 100)
    job.markAssetCompleted('image:2', 200)
    job.markAssetFailed('image:3', {
      errorCategory: DownloadErrorCategory.UrlExpired,
      errorReason: 'HTTP_403',
    })
    job.markAssetCompleted('image:4', 400)

    expect(job.status).toBe(DeliveryJobStatus.PartialFailed)

    const refreshed = new Map([
      [
        'image:3',
        {
          url: 'https://pbs.twimg.com/media/3_fresh.jpg',
        },
      ],
    ])
    const toRetry = job.prepareRetryFailedAssets(refreshed)

    expect(toRetry.map(i => i.assetKey)).toEqual(['image:3'])
    expect(job.status).toBe(DeliveryJobStatus.Downloading)
    expect(job.getAsset('image:1')?.status).toBe(
      MediaFileDeliveryStatus.Completed
    )
    expect(job.getAsset('image:1')?.fileSize).toBe(100)
    expect(job.getAsset('image:3')?.status).toBe(MediaFileDeliveryStatus.Queued)
    expect(job.getAsset('image:3')?.url).toBe(
      'https://pbs.twimg.com/media/3_fresh.jpg'
    )
    expect(job.getAsset('image:3')?.transientRetryCount).toBe(0)
    expect(job.getAsset('image:3')?.urlRefreshCount).toBe(0)
  })

  it('builds a DownloadHistory entity from historyDraft', () => {
    const job = createJob(1, Platform.Threads)
    const downloadTime = new Date('2026-02-01T00:00:00Z')
    const history = job.toDownloadHistory(downloadTime)

    expect(history.id.value).toBe('threads:C8abcXYZ')
    expect(history.postId).toBe('C8abcXYZ')
    expect(history.mapBy((_, p) => p.downloadTime)).toEqual(downloadTime)
    expect(history.mapBy((_, p) => p.tweetUser.mapBy(u => u.screenName))).toBe(
      'alice'
    )
  })
})
