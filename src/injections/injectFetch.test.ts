/**
 * @jest-environment jsdom
 */
import {
  GraphQLContractSource,
  GraphQLOperation,
} from '#enums/graphqlOperation'

const TRACKED_URL =
  'https://api.x.com/graphql/aFq0sIZGLPFhDrTzq51DRg/UserOriginalsTimeline?variables=%7B%7D'
const TRACKED_PATH = '/graphql/aFq0sIZGLPFhDrTzq51DRg/UserOriginalsTimeline'
const MEDIA_BODY =
  '{"data":{"media_url_https":"https://pbs.twimg.com/media/test.jpg"}}'

const makeResponse = (status: number, body: string) =>
  ({ status, clone: () => ({ text: async () => body }) }) as unknown as Response

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))

describe('fetch response and GraphQL contract capturing', () => {
  const originalFetch = jest.fn<Promise<Response>, Parameters<typeof fetch>>()
  const mediaListener = jest.fn<
    void,
    [CustomEvent<MediaHarvest.MediaResponseDetail>]
  >()
  const contractListener = jest.fn<
    void,
    [CustomEvent<MediaHarvest.GraphQLContractDetail>]
  >()

  beforeAll(async () => {
    window.fetch = originalFetch
    await import('./injectFetch')
    document.addEventListener('mh:media-response', mediaListener)
    document.addEventListener('mh:graphql-contract', contractListener)
  })

  afterEach(() => jest.resetAllMocks())

  it.each([
    'UserRepliesTimeline',
    'UserRepostsTimeline',
    'UserVideoTimeline',
    'likesQuery',
    'BookmarkTimeline',
    'tweetNotificationsQuery',
    'ListTimeline',
    'HomeTimeline',
    'TweetResultByRestId',
    'FutureAwesomeTimeline',
  ])('should track %s when body has media candidate hints', async queryName => {
    originalFetch.mockResolvedValue(makeResponse(200, MEDIA_BODY))

    await fetch(`https://api.x.com/graphql/queryId/${queryName}`)
    await flushPromises()

    expect(mediaListener).toHaveBeenCalledTimes(1)
    expect(mediaListener.mock.calls[0][0].detail.path).toBe(
      `/graphql/queryId/${queryName}`
    )
  })

  it.each([
    { inputType: 'string', input: TRACKED_URL },
    { inputType: 'URL', input: new URL(TRACKED_URL) },
    { inputType: 'Request', input: { url: TRACKED_URL } as Request },
  ])(
    'should dispatch the body of a tracked 200 response ($inputType input)',
    async ({ input }) => {
      const response = makeResponse(200, MEDIA_BODY)
      originalFetch.mockResolvedValue(response)

      await expect(fetch(input)).resolves.toBe(response)
      await flushPromises()

      expect(mediaListener).toHaveBeenCalledTimes(1)
      expect(mediaListener.mock.calls[0][0].detail).toEqual({
        path: TRACKED_PATH,
        status: 200,
        body: MEDIA_BODY,
      })
    }
  )

  it.each([
    {
      reason: 'GraphQL response without media hints (Viewer)',
      url: 'https://api.x.com/graphql/a/Viewer',
      status: 200,
      body: '{"data":{"viewer":{}}}',
    },
    {
      reason: 'non-200 status',
      url: TRACKED_URL,
      status: 429,
      body: MEDIA_BODY,
    },
    {
      reason: 'non-GraphQL path',
      url: 'https://api.x.com/1.1/statuses/update.json',
      status: 200,
      body: MEDIA_BODY,
    },
  ])(
    'should not dispatch mh:media-response for $reason',
    async ({ url, status, body }) => {
      originalFetch.mockResolvedValue(makeResponse(status, body))

      await fetch(url)
      await flushPromises()

      expect(mediaListener).not.toHaveBeenCalled()
    }
  )

  it('should pass a rejected fetch through unchanged', async () => {
    const error = new TypeError('Failed to fetch')
    originalFetch.mockRejectedValue(error)

    await expect(fetch(TRACKED_URL)).rejects.toBe(error)
    await flushPromises()

    expect(mediaListener).not.toHaveBeenCalled()
  })

  it.each([
    {
      operationName: GraphQLOperation.TweetDetail,
      queryId: 'fresh-detail-id',
      features: { feat_detail: true },
      fieldToggles: { toggle_detail: false },
    },
    {
      operationName: GraphQLOperation.TweetResultByRestId,
      queryId: 'fresh-rest-id',
      features: { feat_rest: false },
      fieldToggles: { toggle_rest: true },
    },
  ])(
    'captures and deduplicates $operationName contract from 200 response even without media',
    async ({ operationName, queryId, features, fieldToggles }) => {
      const url =
        `https://x.com/i/api/graphql/${queryId}/${operationName}?` +
        new URLSearchParams({
          features: JSON.stringify(features),
          fieldToggles: JSON.stringify(fieldToggles),
        }).toString()

      originalFetch.mockResolvedValue(makeResponse(200, '{"data":{}}'))

      await fetch(url)
      await flushPromises()
      // Second identical request should be deduplicated
      await fetch(url)
      await flushPromises()

      expect(mediaListener).not.toHaveBeenCalled()
      expect(contractListener).toHaveBeenCalledTimes(1)
      expect(contractListener.mock.calls[0][0].detail).toEqual({
        operationName,
        queryId,
        features,
        fieldToggles,
        source: GraphQLContractSource.Network,
      })
    }
  )

  it('does not learn GraphQL contract from non-200 responses', async () => {
    const url =
      'https://x.com/i/api/graphql/dead-id/TweetDetail?features=%7B%22a%22%3Atrue%7D'
    originalFetch.mockResolvedValue(makeResponse(404, '{}'))

    await fetch(url)
    await flushPromises()

    expect(contractListener).not.toHaveBeenCalled()
  })

  it('passively extracts queryId when webpackChunk_twitter_responsive_web executes a module', () => {
    const win = window as unknown as Record<string, unknown>
    const chunkArray: unknown[] = []
    win.webpackChunk_twitter_responsive_web = chunkArray

    const modules: Record<
      string,
      (mod: { exports?: unknown }, exp: unknown, req: unknown) => void
    > = {
      mod1: mod => {
        mod.exports = {
          queryId: 'webpack-learned-detail-id',
          operationName: 'TweetDetail',
        }
      },
      mod2: mod => {
        mod.exports = {
          queryId: 'ignored-home-id',
          operationName: 'HomeTimeline',
        }
      },
    }

    chunkArray.push([[1], modules])

    // Before X executes the module, nothing is dispatched
    expect(contractListener).not.toHaveBeenCalled()

    // Simulate X webpack runtime executing the modules
    const mod1: { exports?: unknown } = { exports: {} }
    modules.mod1(mod1, mod1.exports, undefined)
    const mod2: { exports?: unknown } = { exports: {} }
    modules.mod2(mod2, mod2.exports, undefined)

    expect(contractListener).toHaveBeenCalledTimes(1)
    expect(contractListener.mock.calls[0][0].detail).toEqual({
      operationName: GraphQLOperation.TweetDetail,
      queryId: 'webpack-learned-detail-id',
      source: GraphQLContractSource.Webpack,
    })
  })
})
