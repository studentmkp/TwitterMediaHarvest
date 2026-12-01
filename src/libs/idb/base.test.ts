import { BaseIDB, type IDBMirgration, createUpgradeHandler } from './base'
import { type DBSchema, type IDBPDatabase, deleteDB, openDB } from 'idb'

interface TestDBSchema extends DBSchema {
  items: {
    key: string
    value: { id: string; value: string }
    indexes: { byValue: string }
  }
}

class TestIDB extends BaseIDB<TestDBSchema, number> {
  readonly databaseName: string

  constructor(databaseName: string, version: number) {
    super(version)
    this.databaseName = databaseName
  }
}

describe('unit test for createUpgradeHandler', () => {
  const dbName = 'test-upgrade-handler'
  let client: IDBPDatabase<TestDBSchema> | undefined

  afterEach(async () => {
    client?.close()
    client = undefined
    await deleteDB(dbName)
  })

  it.each([
    {
      name: 'synchronous follow-up migration',
      createV3: (order: string[]): IDBMirgration<TestDBSchema> => {
        return (_db, _oldVersion, _newVersion, tx) => {
          order.push('v3')
          tx.objectStore('items').put({ id: 'from-v3', value: 'done' })
        }
      },
    },
    {
      name: 'asynchronous follow-up migration',
      createV3: (order: string[]): IDBMirgration<TestDBSchema> => {
        return async (_db, _oldVersion, _newVersion, tx) => {
          order.push('v3:start')
          const existing = await tx.objectStore('items').get('a')
          expect(existing?.value).toBe('v2')
          await tx
            .objectStore('items')
            .put({ id: 'from-v3', value: existing?.value ?? '' })
          order.push('v3:end')
        }
      },
    },
  ])(
    'should wait for async migration to finish before running $name',
    async ({ createV3 }) => {
      const order: string[] = []
      const migrations = new Map<number, IDBMirgration<TestDBSchema>>([
        [
          1,
          db => {
            order.push('v1')
            const store = db.createObjectStore('items', { keyPath: 'id' })
            store.put({ id: 'a', value: 'v1' })
          },
        ],
        [
          2,
          async (_db, _oldVersion, _newVersion, tx) => {
            order.push('v2:start')
            const store = tx.objectStore('items')
            let cursor = await store.openCursor()
            while (cursor) {
              await cursor.update({ ...cursor.value, value: 'v2' })
              cursor = await cursor.continue()
            }
            order.push('v2:end')
          },
        ],
        [3, createV3(order)],
      ])

      const db = new TestIDB(dbName, 3).onUpgrade(
        createUpgradeHandler(migrations)
      )

      client = await db.connect()

      expect(client.version).toBe(3)
      expect(await client.get('items', 'a')).toEqual({ id: 'a', value: 'v2' })
      expect(await client.get('items', 'from-v3')).toBeDefined()
      expect(order.indexOf('v2:end')).toBeLessThan(
        order.findIndex(step => step.startsWith('v3'))
      )
    }
  )

  it.each<{
    name: string
    v2: IDBMirgration<TestDBSchema>
  }>([
    {
      name: 'synchronous migration throws',
      v2: (_db, _oldVersion, _newVersion, tx) => {
        tx.objectStore('items').createIndex('byValue', 'value')
        throw new Error('sync migration failure')
      },
    },
    {
      name: 'async migration throws after an await',
      v2: async (_db, _oldVersion, _newVersion, tx) => {
        await tx.objectStore('items').put({ id: 'a', value: 'partial' })
        throw new Error('async migration failure')
      },
    },
    {
      name: 'async migration fails with an IDB ConstraintError',
      v2: async (_db, _oldVersion, _newVersion, tx) => {
        const store = tx.objectStore('items')
        await store.put({ id: 'a', value: 'partial' })
        await store.add({ id: 'a', value: 'duplicate' })
      },
    },
  ])(
    'should abort upgrade without unhandled rejection when $name',
    async ({ v2 }) => {
      const seeded = await openDB<TestDBSchema>(dbName, 1, {
        upgrade(db) {
          db.createObjectStore('items', { keyPath: 'id' })
        },
      })
      await seeded.put('items', { id: 'a', value: 'v1' })
      seeded.close()

      const unhandled: unknown[] = []
      const onUnhandledRejection = (reason: unknown) => {
        unhandled.push(reason)
      }
      process.on('unhandledRejection', onUnhandledRejection)

      const v3 = jest.fn()
      const migrations = new Map<number, IDBMirgration<TestDBSchema>>([
        [2, v2],
        [3, v3],
      ])

      const db = new TestIDB(dbName, 3).onUpgrade(
        createUpgradeHandler(migrations)
      )

      try {
        await expect(db.connect()).rejects.toThrow()
        await new Promise(resolve => setTimeout(resolve, 0))
      } finally {
        process.off('unhandledRejection', onUnhandledRejection)
      }

      expect(unhandled).toEqual([])
      expect(v3).not.toHaveBeenCalled()

      client = await openDB<TestDBSchema>(dbName)
      expect(client.version).toBe(1)
      expect(
        client.transaction('items').store.indexNames.contains('byValue')
      ).toBe(false)
      expect(await client.get('items', 'a')).toEqual({ id: 'a', value: 'v1' })
    }
  )
})
