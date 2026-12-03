/**
 * @jest-environment jsdom
 */
type ThreadsInject = typeof import('./threadsInject')

const script = (body: string, attrs = 'type="application/json" data-sjs') =>
  `<script ${attrs}>${body}</script>`

const post = '{"media":{"code":"A","media_type":1}}'

const makeResponse = (status: number, body: string) =>
  ({ status, clone: () => ({ text: async () => body }) }) as unknown as Response

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))

const isTextType = (responseType: XMLHttpRequestResponseType) =>
  responseType === '' || responseType === 'text'

/**
 * Play an XHR the page made, without a network. As in a browser,
 * `responseText` throws unless the response type is text.
 */
const completeXhr = ({
  url,
  status = 200,
  responseText = post,
  responseType = '',
  response = responseText,
}: {
  url: string
  status?: number
  responseText?: string
  responseType?: XMLHttpRequestResponseType
  response?: unknown
}) => {
  const xhr = new XMLHttpRequest()
  xhr.open('POST', url)
  Object.defineProperties(xhr, {
    status: { value: status },
    responseType: { value: responseType },
    response: { value: response },
    responseText: {
      get: () => {
        if (isTextType(responseType)) return responseText
        throw new DOMException('Not a text response', 'InvalidStateError')
      },
    },
  })
  xhr.dispatchEvent(new ProgressEvent('load'))
}

describe('Threads inject', () => {
  const originalFetch = jest.fn<Promise<Response>, Parameters<typeof fetch>>()
  const listener = jest.fn<void, [CustomEvent<{ body: string }>]>()
  let inject: ThreadsInject

  beforeAll(async () => {
    window.fetch = originalFetch
    inject = await import('./threadsInject')
    document.addEventListener('mh:threads-response', listener)
  })

  afterAll(() => {
    document.removeEventListener('mh:threads-response', listener)
  })

  afterEach(() => {
    jest.resetAllMocks()
    document.head.innerHTML = ''
    document.body.innerHTML = ''
  })

  const dispatchedBodies = () => listener.mock.calls.map(([e]) => e.detail.body)

  describe('page data', () => {
    it.each([
      { name: 'post data', html: script(post), expected: [post] },
      { name: 'other data', html: script('{"config":1}'), expected: [] },
      {
        name: 'post data without data-sjs',
        html: script(post, 'type="application/json"'),
        expected: [],
      },
      {
        name: 'post data in a JS script',
        html: script(post, 'type="text/plain" data-sjs'),
        expected: [],
      },
      {
        name: 'several scripts',
        html: script(post) + script('{}') + script(post),
        expected: [post, post],
      },
    ])('collects $name', ({ html, expected }) => {
      document.body.innerHTML = html
      expect(inject.collectPostData()).toEqual(expected)
    })

    it('dispatches each post data on the document', () => {
      document.body.innerHTML = script(post) + script(post)

      inject.dispatchPostData()

      expect(dispatchedBodies()).toEqual([post, post])
    })
  })

  describe('GraphQL url', () => {
    it.each([
      { name: 'query path', url: '/graphql/query', expected: true },
      { name: 'api path', url: '/api/graphql', expected: true },
      {
        name: 'absolute url',
        url: 'https://www.threads.com/api/graphql',
        expected: true,
      },
      {
        name: 'URL object',
        url: new URL('https://x.test/graphql/query'),
        expected: true,
      },
      {
        name: 'query path with a trailing slash',
        url: '/graphql/query/',
        expected: true,
      },
      {
        name: 'api path with a trailing slash',
        url: '/api/graphql/',
        expected: true,
      },
      {
        name: 'api path with a query string',
        url: '/api/graphql/?doc_id=1',
        expected: true,
      },
      { name: 'longer path', url: '/api/graphql/extra', expected: false },
      { name: 'longer name', url: '/api/graphqlx', expected: false },
      { name: 'bare graphql path', url: '/graphql', expected: false },
      { name: 'root path', url: '/', expected: false },
      { name: 'other api', url: '/ajax/bz', expected: false },
      { name: 'post page', url: '/@zuck/post/DfaNgswkQPG', expected: false },
      { name: 'malformed url', url: 'http://[', expected: false },
    ])('tells a $name', ({ url, expected }) => {
      expect(inject.isThreadsGraphqlUrl(url)).toBe(expected)
    })
  })

  describe('XHR responses', () => {
    const url = '/api/graphql'
    const errors = jest.fn()

    beforeAll(() => window.addEventListener('error', errors))
    afterAll(() => window.removeEventListener('error', errors))

    it.each([
      { name: 'api path', options: { url } },
      { name: 'query path', options: { url: '/graphql/query' } },
      {
        name: 'text-typed',
        options: { url, responseType: 'text' as const },
      },
      {
        name: 'json-typed',
        options: {
          url,
          responseType: 'json' as const,
          response: JSON.parse(post),
        },
      },
    ])('dispatches the body of a $name response', ({ options }) => {
      completeXhr(options)

      expect(dispatchedBodies()).toEqual([post])
      expect(errors).not.toHaveBeenCalled()
    })

    it.each([
      { name: 'other path', options: { url: '/ajax/bz' } },
      { name: 'failed response', options: { url, status: 500 } },
      {
        name: 'response without media',
        options: { url, responseText: '{"data":{"like_count":1}}' },
      },
      {
        name: 'json response without media',
        options: {
          url,
          responseType: 'json' as const,
          response: { data: { like_count: 1 } },
        },
      },
      {
        name: 'json response that failed to parse',
        options: { url, responseType: 'json' as const, response: null },
      },
      {
        name: 'blob response',
        options: {
          url,
          responseType: 'blob' as const,
          response: new Blob([post]),
        },
      },
      {
        name: 'arraybuffer response',
        options: {
          url,
          responseType: 'arraybuffer' as const,
          response: new TextEncoder().encode(post).buffer,
        },
      },
      {
        name: 'document response',
        options: {
          url,
          responseType: 'document' as const,
          response: document.implementation.createHTMLDocument(),
        },
      },
    ])('ignores a $name without throwing', ({ options }) => {
      completeXhr(options)

      expect(listener).not.toHaveBeenCalled()
      expect(errors).not.toHaveBeenCalled()
    })

    it('stops capturing a request reopened on another path', () => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', '/api/graphql')
      xhr.open('GET', '/ajax/bz')
      Object.defineProperties(xhr, {
        status: { value: 200 },
        responseText: { value: post },
      })
      xhr.dispatchEvent(new ProgressEvent('load'))

      expect(listener).not.toHaveBeenCalled()
    })
  })

  describe('fetch responses', () => {
    const url = 'https://www.threads.com/graphql/query'

    it.each([
      { inputType: 'string', input: url },
      { inputType: 'URL', input: new URL(url) },
      { inputType: 'Request', input: new Request(url) },
    ])(
      'dispatches the body of a GraphQL response ($inputType input)',
      async ({ input }) => {
        const response = makeResponse(200, post)
        originalFetch.mockResolvedValue(response)

        await expect(fetch(input)).resolves.toBe(response)
        await flushPromises()

        expect(dispatchedBodies()).toEqual([post])
      }
    )

    it.each([
      {
        name: 'other path',
        url: 'https://www.threads.com/ajax/bz',
        status: 200,
      },
      { name: 'failed response', url, status: 500 },
    ])('ignores a $name', async ({ url, status }) => {
      originalFetch.mockResolvedValue(makeResponse(status, post))

      await fetch(url)
      await flushPromises()

      expect(listener).not.toHaveBeenCalled()
    })

    it('passes a rejected fetch through unchanged', async () => {
      const error = new TypeError('Failed to fetch')
      originalFetch.mockRejectedValue(error)

      await expect(fetch(url)).rejects.toBe(error)
      await flushPromises()

      expect(listener).not.toHaveBeenCalled()
    })

    it('sends no request of its own', async () => {
      originalFetch.mockResolvedValue(makeResponse(200, post))
      const init = { method: 'POST', body: 'variables=%7B%7D' }

      await fetch(url, init)
      await flushPromises()

      expect(originalFetch.mock.calls).toEqual([[url, init]])
    })
  })
})

export {}
