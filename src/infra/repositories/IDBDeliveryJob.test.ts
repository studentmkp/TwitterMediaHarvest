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
import { createUpgradeHandler } from '#libs/idb/base'
import { DownloadIDB, downloadIDB } from '#libs/idb/download/db'
import migrate1 from '#libs/idb/download/migrations/version1'
import migrate2 from '#libs/idb/download/migrations/version2'
import migrate3 from '#libs/idb/download/migrations/version3'
import migrate4 from '#libs/idb/download/migrations/version4'
import migrate5 from '#libs/idb/download/migrations/version5'
import type {
  DownloadDBSchema,
  DownloadDBVersion,
} from '#libs/idb/download/schema'
import { IDBDeliveryJobRepository } from './IDBDeliveryJob'

const makeJob = (postId: string, platform: Platform = Platform.X) =>
  DeliveryJob.create({
    platform,
    postId,
    screenName: 'alice',
    items: [
      {
        assetKey: makeDeliveryAssetKey('image', 1),
        url: `https://pbs.twimg.com/${postId}_1.jpg`,
        filename: `alice_${postId}_1.jpg`,
        mediaType: 'image',
        metadata: {
          creator: 'Alice (@alice)',
          sourceUrl: `https://x.com/alice/status/${postId}`,
          description: 'hello',
          hashtags: ['art'],
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
      },
      {
        assetKey: makeDeliveryAssetKey('image', 2),
        url: `https://pbs.twimg.com/${postId}_2.jpg`,
        filename: `alice_${postId}_2.jpg`,
        mediaType: 'image',
      },
    ],
    historyDraft: {
      platform,
      postId,
      tweetUser: {
        userId: 'u1',
        displayName: 'Alice',
        screenName: 'alice',
      },
      mediaType: MediaType.Image,
      hashtags: ['art'],
      thumbnail: 'https://pbs.twimg.com/thumb.jpg',
      tweetTime: new Date('2026-01-01T00:00:00Z'),
    },
    now: new Date('2026-01-02T00:00:00Z'),
  })

describe('IDBDeliveryJobRepository & IDB v5 migration', () => {
  const repo = new IDBDeliveryJobRepository(downloadIDB)

  afterEach(async () => {
    const client = await downloadIDB.connect()
    await client.clear('deliveryJob')
  })

  it('saves, loads, updates, queries by downloadId, lists unsettled, and removes jobs', async () => {
    const job1 = makeJob('1001', Platform.X)
    job1.markAssetDownloading('image:1', 501)
    job1.markAssetFailed('image:2', {
      errorCategory: DownloadErrorCategory.TransientNetwork,
      errorReason: 'NETWORK_FAILED',
    })

    const job2 = makeJob('C8abc', Platform.Threads)
    job2.markAssetCompleted('image:1', 100)
    job2.markAssetCompleted('image:2', 200)

    expect(await repo.save(job1)).toBeUndefined()
    expect(await repo.save(job2)).toBeUndefined()

    const { value: loaded1, error: err1 } = await repo.getById('1001')
    expect(err1).toBeUndefined()
    expect(loaded1?.id.value).toBe('1001')
    expect(loaded1?.status).toBe(DeliveryJobStatus.Downloading)
    expect(loaded1?.getAsset('image:1')?.downloadId).toBe(501)
    expect(loaded1?.getAsset('image:1')?.metadata?.createdAt).toEqual(
      new Date('2026-01-01T00:00:00Z')
    )
    expect(loaded1?.getAsset('image:2')?.lastErrorReason).toBe('NETWORK_FAILED')

    const { value: byDlId } = await repo.getByDownloadId(501)
    expect(byDlId?.id.value).toBe('1001')

    const { value: missingByDlId } = await repo.getByDownloadId(9999)
    expect(missingByDlId).toBeUndefined()

    const { value: unsettled } = await repo.listUnsettled()
    expect(unsettled?.map(j => j.id.value)).toEqual(['1001'])

    expect(await repo.removeById('1001')).toBeUndefined()
    const { value: afterRemove } = await repo.getById('1001')
    expect(afterRemove).toBeUndefined()
  })

  it('upgrades an existing v4 database to v5 without losing history or records', async () => {
    class TestDownloadIDB extends DownloadIDB {
      override databaseName = 'download-migration-v4-to-v5-test'
    }

    const v4Migrations = new Map<DownloadDBVersion, typeof migrate1>([
      [1, migrate1],
      [2, migrate2],
      [3, migrate3],
      [4, migrate4],
    ])
    const v5Migrations = new Map<DownloadDBVersion, typeof migrate1>([
      [1, migrate1],
      [2, migrate2],
      [3, migrate3],
      [4, migrate4],
      [5, migrate5],
    ])

    const v4Db = new TestDownloadIDB(4).onUpgrade(
      createUpgradeHandler<DownloadDBSchema, DownloadDBVersion>(v4Migrations)
    )
    const v4Client = await v4Db.connect()
    await v4Client.put('history', {
      tweetId: 'legacy-tweet',
      platform: Platform.X,
      userId: 'u1',
      displayName: 'Alice',
      screenName: 'alice',
      tweetTime: new Date('2025-01-01T00:00:00Z'),
      downloadTime: new Date('2025-01-02T00:00:00Z'),
      mediaType: MediaType.Image,
      hashtags: new Set(['legacy']),
    })
    v4Client.close()

    const v5Db = new TestDownloadIDB(5).onUpgrade(
      createUpgradeHandler<DownloadDBSchema, DownloadDBVersion>(v5Migrations)
    )
    const v5Client = await v5Db.connect()

    expect(v5Client.objectStoreNames.contains('deliveryJob')).toBe(true)
    const preserved = await v5Client.get('history', 'legacy-tweet')
    expect(preserved?.tweetId).toBe('legacy-tweet')
    v5Client.close()
  })
})
