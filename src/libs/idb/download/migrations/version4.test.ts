import ConflictAction from '#enums/ConflictAction'
import Platform from '#enums/platform'
import { downloadIDB } from '#libs/idb/download/db'
import type {
  DownloadDBSchema,
  DownloadHistoryItem,
  DownloadRecordItem,
  HashtagItem,
} from '#libs/idb/download/schema'
import { generateDownloadHistoryItem } from '#utils/test/downloadHistoryItem'
import migrate1 from './version1'
import migrate2 from './version2'
import migrate3 from './version3'
import { faker } from '@faker-js/faker/locale/en'
import { type IDBPDatabase, deleteDB, openDB } from 'idb'

type V3HistoryItem = Omit<DownloadHistoryItem, 'platform'>

const generateV3HistoryItem = (): V3HistoryItem => {
  const { platform, ...item } = generateDownloadHistoryItem()
  return { ...item, tweetId: faker.string.numeric(19) }
}

const generateRecordItem = (id: number): DownloadRecordItem => ({
  id,
  tweetInfo: {
    screenName: faker.internet.username(),
    tweetId: faker.string.numeric(19),
  },
  filename: faker.system.fileName(),
  url: faker.internet.url(),
  saveAs: false,
  conflictAction: ConflictAction.Overwrite,
  recordedAt: faker.date.recent().getTime(),
})

type V3Seed = {
  history?: V3HistoryItem[]
  record?: DownloadRecordItem[]
  hashtag?: HashtagItem[]
}

const createV3Database = async (seed: V3Seed) => {
  const db = await openDB<DownloadDBSchema>(downloadIDB.databaseName, 3, {
    upgrade(...args) {
      for (const migrate of [migrate1, migrate2, migrate3]) migrate?.(...args)
    },
  })

  const tx = db.transaction(['history', 'record', 'hashtag'], 'readwrite')
  await Promise.all([
    ...(seed.history ?? []).map(item =>
      // v3 items have no `platform`, which the v4 schema type requires.
      tx.objectStore('history').put(item as DownloadHistoryItem)
    ),
    ...(seed.record ?? []).map(item => tx.objectStore('record').put(item)),
    ...(seed.hashtag ?? []).map(item => tx.objectStore('hashtag').put(item)),
    tx.done,
  ])
  db.close()
}

describe('integrated test for download IDB v4 migration', () => {
  let client: IDBPDatabase<DownloadDBSchema> | undefined

  afterEach(async () => {
    client?.close()
    client = undefined
    await deleteDB(downloadIDB.databaseName)
  })

  it.each([
    { name: 'no history', count: 0 },
    { name: 'a single history item', count: 1 },
    { name: 'many history items', count: 30 },
  ])(
    'should mark every history item as x without losing any when upgrading $name',
    async ({ count }) => {
      const v3Items = Array.from({ length: count }, generateV3HistoryItem)
      await createV3Database({ history: v3Items })

      client = await downloadIDB.connect()
      const migrated = await client.getAll('history')

      expect(migrated).toHaveLength(count)
      expect(migrated).toEqual(
        expect.arrayContaining(
          v3Items.map(item => ({ ...item, platform: Platform.X }))
        )
      )
      expect(
        await client.countFromIndex('history', 'byPlatform', Platform.X)
      ).toBe(count)
    }
  )

  it.each<{ name: 'record' | 'hashtag'; seed: V3Seed }>([
    {
      name: 'record',
      seed: { record: [generateRecordItem(1), generateRecordItem(2)] },
    },
    {
      name: 'hashtag',
      seed: {
        hashtag: [
          { name: 'cat', tweetIds: new Set(['1', '2']) },
          { name: 'dog', tweetIds: new Set(['3']) },
        ],
      },
    },
  ])('should keep $name store data unchanged', async ({ name, seed }) => {
    await createV3Database(seed)

    client = await downloadIDB.connect()

    expect(await client.getAll(name)).toEqual(seed[name])
  })

  it.each([
    { name: 'x', platform: Platform.X, expectedCount: 2 },
    { name: 'threads', platform: Platform.Threads, expectedCount: 3 },
  ])(
    'can query history by platform $name through byPlatform index',
    async ({ platform, expectedCount }) => {
      await createV3Database({
        history: [generateV3HistoryItem(), generateV3HistoryItem()],
      })

      client = await downloadIDB.connect()
      const tx = client.transaction('history', 'readwrite')
      await Promise.all([
        ...['C8abc01', 'C8abc02', 'C8abc03'].map(code =>
          tx.objectStore('history').put({
            ...generateDownloadHistoryItem(),
            tweetId: `threads:${code}`,
            platform: Platform.Threads,
          })
        ),
        tx.done,
      ])

      const items = await client.getAllFromIndex(
        'history',
        'byPlatform',
        platform
      )

      expect(items).toHaveLength(expectedCount)
      expect(items.every(item => item.platform === platform)).toBeTruthy()
    }
  )

  it('should create byPlatform index on fresh install', async () => {
    client = await downloadIDB.connect()

    expect(client.version).toBeGreaterThanOrEqual(4)
    expect(
      client.transaction('history').store.indexNames.contains('byPlatform')
    ).toBeTruthy()
  })
})
