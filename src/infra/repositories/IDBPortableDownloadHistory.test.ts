import {
  DownloadHistory,
  DownloadHistoryId,
} from '#domain/entities/downloadHistory'
import Platform from '#enums/platform'
import { downloadIDB } from '#libs/idb/download/db'
import { generateDownloadHistory } from '#utils/test/downloadHistory'
import { generateDownloadHistoryItem } from '#utils/test/downloadHistoryItem'
import { IDBPortableDownloadHistoryRepository } from './IDBPortableDownloadHistory'
import { faker } from '@faker-js/faker/locale/en'

describe('unit test for indexedDB portable download history repository', () => {
  const mockBlobToUrl = jest.fn().mockResolvedValue('data-url')
  const repo = new IDBPortableDownloadHistoryRepository(downloadIDB)

  beforeEach(async () => {
    const { tx, completeTx } = await downloadIDB.prepareTransaction(
      ['hashtag', 'history'],
      'readwrite'
    )

    tx.objectStore('history').put(generateDownloadHistoryItem())
    tx.objectStore('hashtag').put({
      name: 'beast',
      tweetIds: new Set(['1145141919810']),
    })

    await completeTx()
  })

  afterEach(async () => {
    const { tx, completeTx } = await downloadIDB.prepareTransaction(
      ['hashtag', 'history'],
      'readwrite'
    )
    try {
      await Promise.all([
        tx.objectStore('history').clear(),
        tx.objectStore('hashtag').clear(),
      ])
    } finally {
      await completeTx()
    }
    jest.resetAllMocks()
  })

  it('can export history and return url of exported file', async () => {
    const { value: url, error } = await repo.export(mockBlobToUrl)

    expect(mockBlobToUrl).toHaveBeenCalled()
    expect(error).toBeUndefined()
    expect(url).toBeDefined()
  })

  it('can import history', async () => {
    const histories = faker.helpers.multiple(generateDownloadHistory, {
      count: 10,
    })
    const importError = await repo.import(histories)

    expect(importError).toBeUndefined()
    const { tx, completeTx } = await downloadIDB.prepareTransaction(
      ['hashtag', 'history'],
      'readonly'
    )

    const historyCount = await tx.objectStore('history').count()
    const hashtags = await tx.objectStore('hashtag').getAllKeys()

    await completeTx()

    // Check the existing items was not affected.
    expect(historyCount).toBeGreaterThanOrEqual(
      new Set(histories.map(history => history.id.value)).size
    )
    expect(hashtags).toContain('beast')
  })
  it.each([
    { name: 'x', platform: Platform.X, tweetId: '1145141919810' },
    {
      name: 'threads',
      platform: Platform.Threads,
      tweetId: 'threads:C8abcXYZ',
    },
  ])(
    'should include platform $name in exported items',
    async ({ platform, tweetId }) => {
      const { tx, completeTx } = await downloadIDB.prepareTransaction(
        'history',
        'readwrite'
      )
      tx.objectStore('history').put({
        ...generateDownloadHistoryItem(),
        tweetId,
        platform,
      })
      await completeTx()

      const { value: exported, error } = await repo.export(blob => blob.text())

      expect(error).toBeUndefined()
      expect(JSON.parse(exported as string).items).toContainEqual(
        expect.objectContaining({ tweetId, platform })
      )
    }
  )

  it.each([
    { name: 'x', platform: Platform.X, postId: '2233445566778' },
    { name: 'threads', platform: Platform.Threads, postId: 'D9defUVW' },
  ])(
    'should keep platform $name when importing history',
    async ({ platform, postId }) => {
      const id = DownloadHistoryId.fromPost(platform, postId)
      const history = generateDownloadHistory().mapBy(
        (_, props) => new DownloadHistory(id, { ...props, platform })
      )

      const importError = await repo.import([history])

      expect(importError).toBeUndefined()
      const client = await downloadIDB.connect()
      try {
        const keys = await client.getAllKeysFromIndex(
          'history',
          'byPlatform',
          platform
        )
        expect(keys).toContain(id.value)
      } finally {
        client.close()
      }
    }
  )
})
