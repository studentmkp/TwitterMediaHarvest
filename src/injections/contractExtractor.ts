/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import {
  GraphQLContractSource,
  type GraphQLOperation,
  TRACKED_GRAPHQL_OPERATIONS,
} from '#enums/graphqlOperation'

const GRAPHQL_PATH_PATTERN = /^(?:\/i\/api)?\/graphql\/([^/]+)\/([^/?]+)/

export type ParsedGraphQLPath = {
  queryId: string
  operationName: string
}

export const parseGraphQLPath = (
  pathname: string
): ParsedGraphQLPath | undefined => {
  const match = pathname.match(GRAPHQL_PATH_PATTERN)
  if (!match) return undefined

  const [, queryId, operationName] = match
  if (!queryId || !operationName) return undefined

  return { queryId, operationName }
}

export const isTrackedOperation = (name: string): name is GraphQLOperation =>
  (TRACKED_GRAPHQL_OPERATIONS as readonly string[]).includes(name)

const extractBooleanMap = (
  raw: unknown
): Record<string, boolean> | undefined => {
  let candidate: unknown = raw
  if (typeof candidate === 'string') {
    try {
      candidate = JSON.parse(candidate)
    } catch {
      return undefined
    }
  }

  if (
    typeof candidate !== 'object' ||
    candidate === null ||
    Array.isArray(candidate)
  ) {
    return undefined
  }

  const result: Record<string, boolean> = {}
  let count = 0
  for (const [key, value] of Object.entries(candidate)) {
    if (typeof value === 'boolean') {
      result[key] = value
      count += 1
    }
  }

  return count > 0 ? result : undefined
}

const parseJsonObject = (
  raw: string | undefined
): Record<string, unknown> | undefined => {
  if (!raw) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
    ) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // Ignore non-JSON request bodies
  }
  return undefined
}

export const extractContractFromRequest = (
  url: URL,
  requestBody?: string
): MediaHarvest.GraphQLContractDetail | undefined => {
  const parsedPath = parseGraphQLPath(url.pathname)
  if (!parsedPath || !isTrackedOperation(parsedPath.operationName)) {
    return undefined
  }

  const parsedBody = parseJsonObject(requestBody)
  const features =
    extractBooleanMap(url.searchParams.get('features')) ??
    extractBooleanMap(parsedBody?.features)
  const fieldToggles =
    extractBooleanMap(url.searchParams.get('fieldToggles')) ??
    extractBooleanMap(parsedBody?.fieldToggles)

  return {
    operationName: parsedPath.operationName,
    queryId: parsedPath.queryId,
    ...(features ? { features } : {}),
    ...(fieldToggles ? { fieldToggles } : {}),
    source: GraphQLContractSource.Network,
  }
}

const inspectManifestCandidate = (
  candidate: unknown
): MediaHarvest.GraphQLContractDetail | undefined => {
  try {
    if (
      typeof candidate !== 'object' ||
      candidate === null ||
      Array.isArray(candidate)
    ) {
      return undefined
    }

    const record = candidate as Record<string, unknown>
    const queryId = record.queryId
    const operationName = record.operationName

    if (
      typeof queryId === 'string' &&
      queryId.length > 0 &&
      typeof operationName === 'string' &&
      isTrackedOperation(operationName)
    ) {
      return {
        operationName,
        queryId,
        source: GraphQLContractSource.Webpack,
      }
    }
  } catch {
    // Never fail on exotic getters or proxies
  }

  return undefined
}

export const extractContractsFromWebpackExports = (
  exports: unknown
): MediaHarvest.GraphQLContractDetail[] => {
  const results: MediaHarvest.GraphQLContractDetail[] = []
  const seen = new Set<string>()

  const candidates: unknown[] = [exports]
  try {
    if (
      typeof exports === 'object' &&
      exports !== null &&
      'default' in exports
    ) {
      candidates.push((exports as Record<string, unknown>).default)
    }
  } catch {
    // Ignore getter errors
  }

  for (const candidate of candidates) {
    const manifest = inspectManifestCandidate(candidate)
    if (manifest) {
      const key = `${manifest.operationName}:${manifest.queryId}`
      if (!seen.has(key)) {
        seen.add(key)
        results.push(manifest)
      }
    }
  }

  return results
}

export const hasMediaCandidateHint = (body: string): boolean =>
  body.includes('media_url_https') || body.includes('original_img_url')

const serializeBooleanMap = (map: Record<string, boolean> | undefined) =>
  map
    ? Object.keys(map)
        .sort()
        .map(key => `${key}=${map[key] ? '1' : '0'}`)
        .join(',')
    : ''

export const getContractSignature = (
  detail: MediaHarvest.GraphQLContractDetail
): string =>
  [
    detail.operationName,
    detail.queryId,
    serializeBooleanMap(detail.features),
    serializeBooleanMap(detail.fieldToggles),
  ].join('|')
