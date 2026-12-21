import {
  GraphQLContractSource,
  GraphQLOperation,
} from '#enums/graphqlOperation'
import {
  extractContractFromRequest,
  extractContractsFromWebpackExports,
  getContractSignature,
  hasMediaCandidateHint,
  parseGraphQLPath,
} from './contractExtractor'

describe('contractExtractor', () => {
  it.each([
    {
      pathname: '/i/api/graphql/oCon7R-cgWRFy6EfZjaKfg/TweetDetail',
      expected: {
        queryId: 'oCon7R-cgWRFy6EfZjaKfg',
        operationName: 'TweetDetail',
      },
    },
    {
      pathname: '/graphql/2Acdg-VztGlHX7MjX67Ysw/TweetResultByRestId',
      expected: {
        queryId: '2Acdg-VztGlHX7MjX67Ysw',
        operationName: 'TweetResultByRestId',
      },
    },
    {
      pathname: '/i/api/2/notifications/device_follow.json',
      expected: undefined,
    },
    {
      pathname: '/graphql/',
      expected: undefined,
    },
  ])('parseGraphQLPath($pathname)', ({ pathname, expected }) => {
    expect(parseGraphQLPath(pathname)).toEqual(expected)
  })

  it.each([
    {
      name: 'GET query params with features and fieldToggles',
      url:
        'https://x.com/i/api/graphql/newQueryId/TweetDetail?' +
        new URLSearchParams({
          features: JSON.stringify({
            feat_a: true,
            feat_b: false,
            ignored: 'not-bool',
          }),
          fieldToggles: JSON.stringify({ toggle_a: true }),
        }).toString(),
      body: undefined,
      expected: {
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'newQueryId',
        features: { feat_a: true, feat_b: false },
        fieldToggles: { toggle_a: true },
        source: GraphQLContractSource.Network,
      },
    },
    {
      name: 'POST JSON body with features and fieldToggles',
      url: 'https://api.x.com/graphql/restQid/TweetResultByRestId',
      body: JSON.stringify({
        variables: { tweetId: '123' },
        features: { post_feat: true },
        fieldToggles: { post_toggle: false },
      }),
      expected: {
        operationName: GraphQLOperation.TweetResultByRestId,
        queryId: 'restQid',
        features: { post_feat: true },
        fieldToggles: { post_toggle: false },
        source: GraphQLContractSource.Network,
      },
    },
    {
      name: 'malformed JSON query params still captures queryId',
      url: 'https://x.com/i/api/graphql/validId/TweetDetail?features=%7Bbad',
      body: '{bad',
      expected: {
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'validId',
        source: GraphQLContractSource.Network,
      },
    },
    {
      name: 'untracked operation returns undefined',
      url: 'https://x.com/i/api/graphql/abc/HomeTimeline?features=%7B%22a%22%3Atrue%7D',
      body: undefined,
      expected: undefined,
    },
  ])('extractContractFromRequest: $name', ({ url, body, expected }) => {
    expect(extractContractFromRequest(new URL(url), body)).toEqual(expected)
  })

  it.each([
    {
      name: 'direct manifest export',
      exports: {
        queryId: 'wp-q1',
        operationName: 'TweetDetail',
        operationType: 'query',
      },
      expected: [
        {
          operationName: GraphQLOperation.TweetDetail,
          queryId: 'wp-q1',
          source: GraphQLContractSource.Webpack,
        },
      ],
    },
    {
      name: 'default export manifest',
      exports: {
        default: {
          queryId: 'wp-q2',
          operationName: 'TweetResultByRestId',
        },
      },
      expected: [
        {
          operationName: GraphQLOperation.TweetResultByRestId,
          queryId: 'wp-q2',
          source: GraphQLContractSource.Webpack,
        },
      ],
    },
    {
      name: 'untracked operation manifest',
      exports: {
        queryId: 'wp-q3',
        operationName: 'HomeTimeline',
      },
      expected: [],
    },
    {
      name: 'non-object or empty queryId',
      exports: { queryId: '', operationName: 'TweetDetail' },
      expected: [],
    },
    {
      name: 'null export',
      exports: null,
      expected: [],
    },
  ])('extractContractsFromWebpackExports: $name', ({ exports, expected }) => {
    expect(extractContractsFromWebpackExports(exports)).toEqual(expected)
  })

  it.each([
    {
      name: 'contains media_url_https',
      body: '{"media_url_https":"https://pbs.twimg.com/media/1.jpg"}',
      expected: true,
    },
    {
      name: 'contains original_img_url (X Article)',
      body: '{"original_img_url":"https://pbs.twimg.com/media/art.jpg"}',
      expected: true,
    },
    {
      name: 'plain text response without media hints',
      body: '{"data":{"viewer":{"id":"1"}}}',
      expected: false,
    },
  ])('hasMediaCandidateHint: $name', ({ body, expected }) => {
    expect(hasMediaCandidateHint(body)).toBe(expected)
  })

  it('getContractSignature produces identical signature regardless of key ordering', () => {
    const sig1 = getContractSignature({
      operationName: GraphQLOperation.TweetDetail,
      queryId: 'q1',
      features: { b: false, a: true },
      fieldToggles: { y: true, x: false },
      source: GraphQLContractSource.Network,
    })
    const sig2 = getContractSignature({
      operationName: GraphQLOperation.TweetDetail,
      queryId: 'q1',
      features: { a: true, b: false },
      fieldToggles: { x: false, y: true },
      source: GraphQLContractSource.Network,
    })

    expect(sig1).toBe(sig2)
  })
})
