import { GraphQLContract } from '#domain/valueObjects/graphqlContract'
import { GraphQLOperation } from '#enums/graphqlOperation'
import { InMemoryStorageProxy } from '#mocks/storageProxy'
import type { GraphQLContractCollection } from '#schema'
import { LocalGraphQLContractRepository } from './graphqlContract'

describe('LocalGraphQLContractRepository', () => {
  let storageProxy: InMemoryStorageProxy<GraphQLContractCollection>
  let repo: LocalGraphQLContractRepository

  beforeEach(() => {
    storageProxy = new InMemoryStorageProxy<GraphQLContractCollection>()
    repo = new LocalGraphQLContractRepository(storageProxy)
  })

  it('returns undefined when no contract is stored', async () => {
    await expect(
      repo.get(GraphQLOperation.TweetDetail)
    ).resolves.toBeUndefined()
  })

  it.each([
    {
      operation: GraphQLOperation.TweetDetail,
      queryId: 'detail-q1',
      features: { feat_a: true },
      fieldToggles: { toggle_a: false },
    },
    {
      operation: GraphQLOperation.TweetResultByRestId,
      queryId: 'rest-q1',
      features: undefined,
      fieldToggles: undefined,
    },
  ])(
    'saves and retrieves $operation contract',
    async ({ operation, queryId, features, fieldToggles }) => {
      const capturedAt = new Date('2026-06-01T12:00:00Z')
      await repo.save(
        GraphQLContract.create({
          operationName: operation,
          queryId,
          ...(features ? { features } : {}),
          ...(fieldToggles ? { fieldToggles } : {}),
          capturedAt,
        })
      )

      const stored = await repo.get(operation)
      expect(stored).toBeDefined()
      expect(stored?.operationName).toBe(operation)
      expect(stored?.queryId).toBe(queryId)
      expect(stored?.features).toEqual(features)
      expect(stored?.fieldToggles).toEqual(fieldToggles)
      expect(stored?.capturedAt).toEqual(capturedAt)
    }
  )

  it('preserves existing features when a webpack-only contract updates queryId', async () => {
    await repo.save(
      GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q1',
        features: { a: true },
        fieldToggles: { t: true },
        capturedAt: new Date('2026-06-01T00:00:00Z'),
      })
    )

    await repo.save(
      GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q2',
        capturedAt: new Date('2026-06-02T00:00:00Z'),
      })
    )

    const stored = await repo.get(GraphQLOperation.TweetDetail)
    expect(stored?.queryId).toBe('q2')
    expect(stored?.features).toEqual({ a: true })
    expect(stored?.fieldToggles).toEqual({ t: true })
  })

  it('invalidates a contract and prevents stale re-writes of the same queryId', async () => {
    await repo.save(
      GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'dead-q',
        features: { a: true },
        capturedAt: new Date('2026-06-01T00:00:00Z'),
      })
    )

    await repo.invalidate(GraphQLOperation.TweetDetail, 'dead-q')
    await expect(
      repo.get(GraphQLOperation.TweetDetail)
    ).resolves.toBeUndefined()

    // Stale tab sends the same queryId from webpack
    await repo.save(
      GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'dead-q',
        capturedAt: new Date('2026-06-02T00:00:00Z'),
      })
    )
    await expect(
      repo.get(GraphQLOperation.TweetDetail)
    ).resolves.toBeUndefined()

    // Fresh tab captures a new queryId
    await repo.save(
      GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'fresh-q',
        features: { a: true, b: false },
        capturedAt: new Date('2026-06-03T00:00:00Z'),
      })
    )
    const recovered = await repo.get(GraphQLOperation.TweetDetail)
    expect(recovered?.queryId).toBe('fresh-q')
    expect(recovered?.features).toEqual({ a: true, b: false })
  })

  it('records a tombstone when invalidating a queryId not yet stored', async () => {
    await repo.invalidate(GraphQLOperation.TweetResultByRestId, 'dead-q')
    await repo.save(
      GraphQLContract.create({
        operationName: GraphQLOperation.TweetResultByRestId,
        queryId: 'dead-q',
        capturedAt: new Date('2026-06-01T00:00:00Z'),
      })
    )

    await expect(
      repo.get(GraphQLOperation.TweetResultByRestId)
    ).resolves.toBeUndefined()
  })
})
