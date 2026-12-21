import { GraphQLOperation } from '#enums/graphqlOperation'
import { GraphQLContract } from './graphqlContract'

describe('GraphQLContract', () => {
  const baseDate = new Date('2026-06-01T00:00:00Z')
  const laterDate = new Date('2026-06-02T00:00:00Z')

  it.each([
    {
      name: 'valid contract without invalidation',
      props: {
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q1',
        capturedAt: baseDate,
      },
      expected: true,
    },
    {
      name: 'empty queryId',
      props: {
        operationName: GraphQLOperation.TweetDetail,
        queryId: '',
        capturedAt: baseDate,
      },
      expected: false,
    },
    {
      name: 'queryId matches invalidatedQueryId',
      props: {
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q1',
        capturedAt: baseDate,
        invalidatedQueryId: 'q1',
      },
      expected: false,
    },
    {
      name: 'queryId differs from invalidatedQueryId',
      props: {
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q2',
        capturedAt: baseDate,
        invalidatedQueryId: 'q1',
      },
      expected: true,
    },
  ])('isUsable returns $expected for $name', ({ props, expected }) => {
    const contract = GraphQLContract.create(props)
    expect(contract.isUsable).toBe(expected)
  })

  it.each([
    {
      name: 'keeps invalidated state when incoming has same invalidated queryId and no params (e.g. stale webpack)',
      existing: GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q1',
        features: { a: true },
        capturedAt: baseDate,
        invalidatedQueryId: 'q1',
      }),
      incoming: GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q1',
        capturedAt: laterDate,
      }),
      expectedUsable: false,
      expectedQueryId: 'q1',
      expectedFeatures: { a: true },
      expectedFieldToggles: undefined,
    },
    {
      name: 'keeps invalidated state when incoming has identical params for invalidated queryId',
      existing: GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q1',
        features: { a: true },
        fieldToggles: { t: false },
        capturedAt: baseDate,
        invalidatedQueryId: 'q1',
      }),
      incoming: GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q1',
        features: { a: true },
        fieldToggles: { t: false },
        capturedAt: laterDate,
      }),
      expectedUsable: false,
      expectedQueryId: 'q1',
      expectedFeatures: { a: true },
      expectedFieldToggles: { t: false },
    },
    {
      name: 'revives contract when incoming brings updated features for same queryId',
      existing: GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q1',
        features: { a: true },
        capturedAt: baseDate,
        invalidatedQueryId: 'q1',
      }),
      incoming: GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q1',
        features: { a: true, b: true },
        capturedAt: laterDate,
      }),
      expectedUsable: true,
      expectedQueryId: 'q1',
      expectedFeatures: { a: true, b: true },
      expectedFieldToggles: undefined,
    },
    {
      name: 'preserves existing usable features and fieldToggles when webpack updates queryId only',
      existing: GraphQLContract.create({
        operationName: GraphQLOperation.TweetResultByRestId,
        queryId: 'q1',
        features: { a: true },
        fieldToggles: { t: true },
        capturedAt: baseDate,
      }),
      incoming: GraphQLContract.create({
        operationName: GraphQLOperation.TweetResultByRestId,
        queryId: 'q2',
        capturedAt: laterDate,
      }),
      expectedUsable: true,
      expectedQueryId: 'q2',
      expectedFeatures: { a: true },
      expectedFieldToggles: { t: true },
    },
    {
      name: 'clears invalidation and drops stale params when new webpack queryId arrives on invalidated contract',
      existing: GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q1',
        features: { old: true },
        capturedAt: baseDate,
        invalidatedQueryId: 'q1',
      }),
      incoming: GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q2',
        capturedAt: laterDate,
      }),
      expectedUsable: true,
      expectedQueryId: 'q2',
      expectedFeatures: undefined,
      expectedFieldToggles: undefined,
    },
    {
      name: 'replaces queryId, features, and fieldToggles from a full network capture',
      existing: GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q1',
        features: { old: true },
        fieldToggles: { oldToggle: true },
        capturedAt: baseDate,
      }),
      incoming: GraphQLContract.create({
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'q2',
        features: { fresh: true },
        fieldToggles: { freshToggle: false },
        capturedAt: laterDate,
      }),
      expectedUsable: true,
      expectedQueryId: 'q2',
      expectedFeatures: { fresh: true },
      expectedFieldToggles: { freshToggle: false },
    },
  ])(
    'mergeWith: $name',
    ({
      existing,
      incoming,
      expectedUsable,
      expectedQueryId,
      expectedFeatures,
      expectedFieldToggles,
    }) => {
      const merged = existing.mergeWith(incoming)
      expect(merged.isUsable).toBe(expectedUsable)
      expect(merged.queryId).toBe(expectedQueryId)
      expect(merged.features).toEqual(expectedFeatures)
      expect(merged.fieldToggles).toEqual(expectedFieldToggles)
    }
  )

  it('markInvalidated marks the current or specified queryId as invalidated', () => {
    const contract = GraphQLContract.create({
      operationName: GraphQLOperation.TweetDetail,
      queryId: 'q1',
      capturedAt: baseDate,
    })

    const invalidatedDefault = contract.markInvalidated()
    expect(invalidatedDefault.isUsable).toBe(false)
    expect(invalidatedDefault.invalidatedQueryId).toBe('q1')

    const invalidatedSpecific = contract.markInvalidated('q-other')
    expect(invalidatedSpecific.isUsable).toBe(true)
    expect(invalidatedSpecific.invalidatedQueryId).toBe('q-other')
  })
})
