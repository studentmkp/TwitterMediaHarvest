/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { ThreadsEvent } from '../contentScript/threads/event'

/** The server renders the page data into these JSON scripts. */
const DATA_SCRIPT = 'script[type="application/json"][data-sjs]'

/** Only bodies with media are worth sending. */
const POST_MARKER = '"media_type"'

/**
 * Paths of the GraphQL requests the Threads web app makes as the user
 * scrolls a feed, a profile or search results.
 */
export const enum ThreadsGraphqlPath {
  Query = '/graphql/query',
  Api = '/api/graphql',
}

const graphqlPaths: ReadonlySet<string> = new Set([
  ThreadsGraphqlPath.Query,
  ThreadsGraphqlPath.Api,
])

/** Never throws, so the page's own requests are never broken. */
export const isThreadsGraphqlUrl = (url: unknown): boolean => {
  try {
    const { pathname } = new URL(String(url), location.href)
    return graphqlPaths.has(pathname.replace(/\/+$/, ''))
  } catch {
    return false
  }
}

const dispatchResponse = (body: string) => {
  if (!body.includes(POST_MARKER)) return
  document.dispatchEvent(
    new CustomEvent(ThreadsEvent.Response, { detail: { body } })
  )
}

export const collectPostData = (root: ParentNode = document): string[] =>
  [...root.querySelectorAll<HTMLScriptElement>(DATA_SCRIPT)]
    .map(script => script.textContent ?? '')
    .filter(body => body.includes(POST_MARKER))

export const dispatchPostData = (root: ParentNode = document) => {
  collectPostData(root).forEach(dispatchResponse)
}

/*
 * Responses are only read, never requested: the page sends its own requests
 * and this script sends none.
 */

/**
 * A JSON response is already parsed, so it is turned back into text.
 * Binary and document responses cannot hold post data and are skipped.
 */
const xhrBodyOf = (xhr: XMLHttpRequest): string | undefined => {
  switch (xhr.responseType) {
    case '':
    case 'text':
      return xhr.responseText
    case 'json':
      return JSON.stringify(xhr.response)
    default:
      return undefined
  }
}

function captureXhrResponse(this: XMLHttpRequest) {
  if (this.status !== 200) return
  const body = xhrBodyOf(this)
  if (body !== undefined) dispatchResponse(body)
}

XMLHttpRequest.prototype.open = new Proxy(XMLHttpRequest.prototype.open, {
  apply(target, thisArg: XMLHttpRequest, args: [string, string | URL]) {
    if (isThreadsGraphqlUrl(args[1]))
      thisArg.addEventListener('load', captureXhrResponse)
    else thisArg.removeEventListener('load', captureXhrResponse)
    return Reflect.apply(target, thisArg, args)
  },
})

const urlOf = (input: RequestInfo | URL): unknown =>
  input instanceof Request ? input.url : input

if (typeof window.fetch === 'function') {
  window.fetch = new Proxy(window.fetch, {
    apply(target, thisArg, args: Parameters<typeof fetch>) {
      const response: Promise<Response> = Reflect.apply(target, thisArg, args)

      if (isThreadsGraphqlUrl(urlOf(args[0])))
        response
          .then(res => (res.status === 200 ? res.clone().text() : ''))
          .then(dispatchResponse)
          .catch(() => undefined)

      return response
    },
  })
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => dispatchPostData(), {
    once: true,
  })
} else {
  dispatchPostData()
}
