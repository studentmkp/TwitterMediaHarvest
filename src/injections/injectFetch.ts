/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import {
  extractContractFromRequest,
  extractContractsFromWebpackExports,
  getContractSignature,
  hasMediaCandidateHint,
  parseGraphQLPath,
} from './contractExtractor'

const DEVICE_FOLLOW_PATTERN =
  /^(?:\/i\/api)?\/2\/notifications\/device_follow\.json$/

const matchInterceptablePath = (path: string): boolean =>
  parseGraphQLPath(path) !== undefined || DEVICE_FOLLOW_PATTERN.test(path)

const enum MediaHarvestEvent {
  MediaResponse = 'mh:media-response',
  GraphQLContract = 'mh:graphql-contract',
}

type TrackedXhrMeta = {
  method: string
  url: URL
  requestBody?: string
}

const trackedXhrWeakMap = new WeakMap<XMLHttpRequest, TrackedXhrMeta>()
const dispatchedContractSignatures = new Set<string>()

function validateUrl(url: string | URL | undefined): URL | undefined {
  if (!url) return undefined
  if (url instanceof URL) return url
  if (URL.canParse(url)) return new URL(url)
  if (typeof location !== 'undefined' && URL.canParse(url, location.href)) {
    return new URL(url, location.href)
  }
  return undefined
}

function handleTrackedResponse(
  url: URL,
  responseBody: string,
  requestBody?: string
) {
  const contract = extractContractFromRequest(url, requestBody)
  if (contract) {
    dispatchGraphQLContract(contract)
  }

  if (hasMediaCandidateHint(responseBody)) {
    dispatchMediaResponse({
      path: url.pathname,
      status: 200,
      body: responseBody,
    })
  }
}

XMLHttpRequest.prototype.open = new Proxy(XMLHttpRequest.prototype.open, {
  apply(target, thisArg: XMLHttpRequest, args) {
    const [method, url] = args

    const validUrl = validateUrl(url)
    if (validUrl && matchInterceptablePath(validUrl.pathname)) {
      if (__DEV__)
        // eslint-disable-next-line no-console
        console.debug(`[MH:Injection] Track ${method} ${validUrl.pathname}`)

      thisArg.addEventListener('load', captureResponse)
      trackedXhrWeakMap.set(thisArg, {
        method,
        url: validUrl,
      })
    }

    return Reflect.apply(target, thisArg, args)
  },
})

XMLHttpRequest.prototype.send = new Proxy(XMLHttpRequest.prototype.send, {
  apply(target, thisArg: XMLHttpRequest, args) {
    const meta = trackedXhrWeakMap.get(thisArg)
    if (meta && typeof args[0] === 'string') {
      meta.requestBody = args[0]
    }
    return Reflect.apply(target, thisArg, args)
  },
})

function captureResponse(this: XMLHttpRequest, _ev: ProgressEvent) {
  if (this.status === 200) {
    const meta = trackedXhrWeakMap.get(this)
    const url = meta?.url ?? validateUrl(this.responseURL)
    if (!url) return

    handleTrackedResponse(url, this.responseText, meta?.requestBody)
  } else if (__DEV__) {
    // eslint-disable-next-line no-console
    console.debug(
      `[MH:Injection] Skip response ${this.responseURL} (status ${this.status})`
    )
  }
}

window.fetch = new Proxy(window.fetch, {
  apply(target, thisArg, args: Parameters<typeof fetch>) {
    const [input, init] = args
    const responsePromise: Promise<Response> = Reflect.apply(
      target,
      thisArg,
      args
    )

    const validUrl = validateUrl(
      typeof input === 'string' || input instanceof URL ? input : input.url
    )
    const requestBody = typeof init?.body === 'string' ? init.body : undefined

    if (validUrl && matchInterceptablePath(validUrl.pathname)) {
      if (__DEV__)
        // eslint-disable-next-line no-console
        console.debug(
          `[MH:Injection] Track fetch ${init?.method ?? 'GET'} ${validUrl.pathname}`
        )

      // Registered before the page gets the promise, so `clone()` runs before
      // the page reads the body. The page always gets the original promise.
      responsePromise
        .then(async response => {
          if (response.status !== 200) {
            if (__DEV__)
              // eslint-disable-next-line no-console
              console.debug(
                `[MH:Injection] Skip response ${validUrl.pathname} (status ${response.status})`
              )
            return
          }

          const body = await response.clone().text()
          handleTrackedResponse(validUrl, body, requestBody)
        })
        .catch(error => {
          if (__DEV__)
            // eslint-disable-next-line no-console
            console.debug(
              `[MH:Injection] Skip fetch ${validUrl.pathname}`,
              error
            )
        })
    }

    return responsePromise
  },
})

type WebpackModuleFactory = (
  module: { exports?: unknown },
  exports: unknown,
  require: unknown
) => unknown

type WebpackChunk = [unknown, Record<string, WebpackModuleFactory>?, unknown?]

const WEBPACK_CHUNK_GLOBAL = 'webpackChunk_twitter_responsive_web'
const wrappedFactories = new WeakSet<WebpackModuleFactory>()
const hookedChunkArrays = new WeakSet<object>()

function wrapModuleFactory(
  factory: WebpackModuleFactory
): WebpackModuleFactory {
  if (wrappedFactories.has(factory)) return factory

  const wrapped: WebpackModuleFactory = function (
    this: unknown,
    mod,
    exp,
    req
  ) {
    const result = factory.call(this, mod, exp, req)
    try {
      const manifests = [
        ...extractContractsFromWebpackExports(mod?.exports),
        ...(exp !== mod?.exports
          ? extractContractsFromWebpackExports(exp)
          : []),
      ]
      for (const manifest of manifests) {
        dispatchGraphQLContract(manifest)
      }
    } catch {
      // Passive inspection must never disrupt X module loading
    }
    return result
  }

  wrappedFactories.add(factory)
  wrappedFactories.add(wrapped)
  return wrapped
}

function wrapWebpackChunk(chunk: unknown) {
  if (!Array.isArray(chunk)) return
  const modules = (chunk as WebpackChunk)[1]
  if (!modules || typeof modules !== 'object') return

  for (const key of Object.keys(modules)) {
    const factory = modules[key]
    if (typeof factory === 'function') {
      modules[key] = wrapModuleFactory(factory)
    }
  }
}

function hookWebpackChunkArray(chunkArray: unknown[]) {
  if (hookedChunkArrays.has(chunkArray)) return
  hookedChunkArrays.add(chunkArray)

  for (const existingChunk of chunkArray) {
    wrapWebpackChunk(existingChunk)
  }

  const originalPush = chunkArray.push
  if (typeof originalPush !== 'function') return

  chunkArray.push = new Proxy(originalPush, {
    apply(target, thisArg, args) {
      try {
        for (const chunk of args) {
          wrapWebpackChunk(chunk)
        }
      } catch {
        // Never break webpack chunk push
      }
      return Reflect.apply(target, thisArg, args)
    },
  })
}

function installWebpackChunkHook() {
  try {
    const win = window as unknown as Record<string, unknown>
    const current = win[WEBPACK_CHUNK_GLOBAL]

    if (Array.isArray(current)) {
      hookWebpackChunkArray(current)
      return
    }

    const descriptor = Object.getOwnPropertyDescriptor(
      win,
      WEBPACK_CHUNK_GLOBAL
    )
    if (descriptor && descriptor.configurable === false) return

    let stored: unknown = current
    Object.defineProperty(win, WEBPACK_CHUNK_GLOBAL, {
      configurable: true,
      enumerable: true,
      get() {
        return stored
      },
      set(nextValue: unknown) {
        stored = nextValue
        if (Array.isArray(nextValue)) {
          try {
            hookWebpackChunkArray(nextValue)
          } catch {
            // Never disrupt assignment
          }
        }
      },
    })
  } catch {
    // Defensive: never prevent script initialization
  }
}

installWebpackChunkHook()

function dispatchMediaResponse(detail: MediaHarvest.MediaResponseDetail) {
  if (__DEV__)
    // eslint-disable-next-line no-console
    console.debug(
      `[MH:Injection] Capture response ${detail.path} (${detail.body.length} chars)`
    )

  document.dispatchEvent(
    new CustomEvent<MediaHarvest.MediaResponseDetail>(
      MediaHarvestEvent.MediaResponse,
      { detail }
    )
  )
}

function dispatchGraphQLContract(detail: MediaHarvest.GraphQLContractDetail) {
  const signature = getContractSignature(detail)
  if (dispatchedContractSignatures.has(signature)) return
  dispatchedContractSignatures.add(signature)

  if (__DEV__)
    // eslint-disable-next-line no-console
    console.debug(
      `[MH:Injection] Capture contract ${detail.operationName} (${detail.queryId}) via ${detail.source}`
    )

  document.dispatchEvent(
    new CustomEvent<MediaHarvest.GraphQLContractDetail>(
      MediaHarvestEvent.GraphQLContract,
      { detail }
    )
  )
}

export {}
