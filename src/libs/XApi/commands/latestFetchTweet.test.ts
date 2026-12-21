/**
 * @jest-environment jsdom
 */
import { MockCommandCache } from '../mock/commandCache'
import { FetchTweetError, ParseTweetError } from './abstractFetchTweet'
import {
  LatestFetchTweetCommand,
  STATIC_TWEET_DETAIL_QUERY_ID,
} from './latestFetchTweet'
import fs from 'node:fs'
import path from 'node:path'

describe('unit test for latest fetch tweet command', () => {
  const mockResponseBody = JSON.parse(
    fs.readFileSync(
      path.resolve(
        __dirname,
        '..',
        '..',
        '..',
        'test-data',
        'TweetDetail.json'
      ),
      { encoding: 'utf-8' }
    )
  )

  const mockCache = new MockCommandCache()

  it.each([
    { cacheProvider: async () => mockCache },
    { cacheProvider: mockCache },
  ])('can cache', async ({ cacheProvider }) => {
    const command = new LatestFetchTweetCommand({
      tweetId: '1901057939403608167',
      csrfToken: 'token',
      cacheProvider: cacheProvider,
    })

    const request = await command.prepareRequest({
      hostname: 'x.com',
      protocol: 'https',
    })

    const response = new Response(mockResponseBody, {
      headers: new Headers({ 'x-rate-limit-remaining': '100' }),
      status: 200,
    })

    await command.putIntoCache(request, response)

    const cachedResponse = await command.readFromCache(request)
    expect(cachedResponse).toBeDefined()
  })

  it('can prepare request', async () => {
    const command = new LatestFetchTweetCommand({
      tweetId: '1901057939403608167',
      csrfToken: 'token',
      cacheProvider: mockCache,
    })

    const request = await command.prepareRequest({
      hostname: 'x.com',
      protocol: 'https',
    })

    expect(request instanceof Request).toBeTrue()
  })

  it.each([
    { tweetId: '1901057939403608167', responseType: 'image' },
    { tweetId: '1900881067713982967', responseType: 'video' },
    { tweetId: '1829835601941823508', responseType: 'tagged-video' },
  ])(
    'should return a successful result when the $responseType response is ok',
    async ({ responseType, tweetId }) => {
      const command = new LatestFetchTweetCommand({
        tweetId: tweetId,
        csrfToken: 'token',
        cacheProvider: mockCache,
      })

      const resetTimeInSecond = 18888888

      const result = await command.resolveResponse(
        new Response(JSON.stringify(mockResponseBody[responseType]), {
          headers: new Headers({
            'x-rate-limit-remaining': '100',
            'x-rate-limit-reset': resetTimeInSecond.toString(),
          }),
          status: 200,
        })
      )

      expect(result).toMatchSnapshot()
      expect(result.$metadata.httpStatusCode).toBe(200)
      expect(result.$metadata.remainingQuota).toBe(100)
      expect(result.$metadata.quotaResetTime).toEqual(
        new Date(resetTimeInSecond * 1000)
      )
      expect(result.tweetResult.error).toBeUndefined()
      expect(result.tweetResult.value).toBeDefined()
    }
  )

  it('should handle a parse error when body is not json', async () => {
    const command = new LatestFetchTweetCommand({
      tweetId: '1901057939403608167',
      csrfToken: 'token',
      cacheProvider: mockCache,
    })

    const invalidBodyResponse = 'Invalid body'
    const resetTimeInSecond = 18888888

    const result = await command.resolveResponse(
      new Response(invalidBodyResponse, {
        headers: new Headers({
          'x-rate-limit-remaining': '100',
          'x-rate-limit-reset': resetTimeInSecond.toString(),
        }),
        status: 200,
      })
    )

    expect(result).toMatchSnapshot()
    expect(result.$metadata.httpStatusCode).toBe(200)
    expect(result.$metadata.remainingQuota).toBe(100)
    expect(result.$metadata.quotaResetTime).toEqual(
      new Date(resetTimeInSecond * 1000)
    )
    expect(result.tweetResult.error instanceof ParseTweetError).toBeTrue()
    expect(result.tweetResult.value).toBeUndefined()
  })

  it('should handle a parse error', async () => {
    const command = new LatestFetchTweetCommand({
      tweetId: '1901057939403608167',
      csrfToken: 'token',
      cacheProvider: mockCache,
    })

    const invalidJsonResponse = JSON.stringify({ error: 'invalid json' })
    const resetTimeInSecond = 18888888

    const result = await command.resolveResponse(
      new Response(invalidJsonResponse, {
        headers: new Headers({
          'x-rate-limit-remaining': '100',
          'x-rate-limit-reset': resetTimeInSecond.toString(),
        }),
        status: 200,
      })
    )

    expect(result).toMatchSnapshot()
    expect(result.$metadata.httpStatusCode).toBe(200)
    expect(result.$metadata.remainingQuota).toBe(100)
    expect(result.$metadata.quotaResetTime).toEqual(
      new Date(resetTimeInSecond * 1000)
    )
    expect(result.tweetResult.error instanceof ParseTweetError).toBeTrue()
    expect(result.tweetResult.value).toBeUndefined()
  })

  it('should handle FetchTweetError', async () => {
    const command = new LatestFetchTweetCommand({
      tweetId: '1901057939403608167',
      csrfToken: 'token',
      cacheProvider: mockCache,
    })

    const errorResponse = JSON.stringify({ error: 'Tweet not found' })
    const resetTimeInSecond = 18888888

    const result = await command.resolveResponse(
      new Response(errorResponse, {
        headers: new Headers({
          'x-rate-limit-remaining': '100',
          'x-rate-limit-reset': resetTimeInSecond.toString(),
        }),
        status: 404,
      })
    )

    expect(result).toMatchSnapshot()
    expect(result.$metadata.httpStatusCode).toBe(404)
    expect(result.$metadata.remainingQuota).toBe(100)
    expect(result.$metadata.quotaResetTime).toEqual(
      new Date(resetTimeInSecond * 1000)
    )
    expect(result.tweetResult.error instanceof FetchTweetError).toBeTrue()
    expect(result.tweetResult.value).toBeUndefined()
  })

  it.each([
    {
      name: 'full dynamic contract override',
      contract: {
        queryId: 'dynamic-detail-id',
        features: { custom_feat: true },
        fieldToggles: { custom_toggle: false },
      },
      expectedQueryId: 'dynamic-detail-id',
      expectedFeatures: { custom_feat: true },
      expectedFieldToggles: { custom_toggle: false },
    },
    {
      name: 'queryId-only override falls back to static features and fieldToggles',
      contract: {
        queryId: 'webpack-detail-id',
      },
      expectedQueryId: 'webpack-detail-id',
      expectedFeatures: undefined,
      expectedFieldToggles: undefined,
    },
    {
      name: 'no contract uses static queryId',
      contract: undefined,
      expectedQueryId: STATIC_TWEET_DETAIL_QUERY_ID,
      expectedFeatures: undefined,
      expectedFieldToggles: undefined,
    },
  ])(
    'builds request URL with dynamic contract: $name',
    async ({
      contract,
      expectedQueryId,
      expectedFeatures,
      expectedFieldToggles,
    }) => {
      const command = new LatestFetchTweetCommand({
        tweetId: '1901057939403608167',
        csrfToken: 'token',
        cacheProvider: mockCache,
        contract,
      })

      const request = await command.prepareRequest({
        hostname: 'x.com',
        protocol: 'https',
      })
      const url = new URL(request.url)

      expect(url.pathname).toBe(`/i/api/graphql/${expectedQueryId}/TweetDetail`)
      if (expectedFeatures) {
        expect(JSON.parse(url.searchParams.get('features') ?? '{}')).toEqual(
          expectedFeatures
        )
      } else {
        expect(
          Object.keys(JSON.parse(url.searchParams.get('features') ?? '{}'))
            .length
        ).toBeGreaterThan(0)
      }
      if (expectedFieldToggles) {
        expect(
          JSON.parse(url.searchParams.get('fieldToggles') ?? '{}')
        ).toEqual(expectedFieldToggles)
      } else {
        expect(
          Object.keys(JSON.parse(url.searchParams.get('fieldToggles') ?? '{}'))
            .length
        ).toBeGreaterThan(0)
      }
    }
  )

  it('parses v2 TweetDetail response via graph extractor fallback', async () => {
    const v2Body = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../parsers/v2/test-data/TweetDetail.json'),
        'utf-8'
      )
    )
    const targetId = '2111733544150258175'

    const command = new LatestFetchTweetCommand({
      tweetId: targetId,
      csrfToken: 'token',
      cacheProvider: mockCache,
    })

    const result = await command.resolveResponse(
      new Response(JSON.stringify(v2Body), { status: 200 })
    )

    expect(result.tweetResult.error).toBeUndefined()
    expect(result.tweetResult.value?.id).toBe(targetId)
  })
})
