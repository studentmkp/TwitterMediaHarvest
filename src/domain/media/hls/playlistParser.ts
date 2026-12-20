/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { toErrorResult, toSuccessResult } from '#utils/result'

export type HlsAudioRendition = {
  groupId: string
  name: string
  url: string
  isDefault: boolean
  isAutoselect: boolean
}

export type HlsStreamVariant = {
  url: string
  bandwidth: number
  averageBandwidth?: number
  resolution?: { width: number; height: number }
  codecs?: string
  audioGroupId?: string
}

export type HlsMasterPlaylist = {
  kind: 'master'
  variants: HlsStreamVariant[]
  audioRenditions: HlsAudioRendition[]
}

export type HlsByteRange = {
  length: number
  offset: number
}

export type HlsInitMap = {
  url: string
  byteRange?: HlsByteRange
}

export type HlsSegment = {
  url: string
  duration: number
  byteRange?: HlsByteRange
}

export type HlsMediaPlaylist = {
  kind: 'media'
  initMap?: HlsInitMap
  segments: HlsSegment[]
}

export type ParsedHlsPlaylist = HlsMasterPlaylist | HlsMediaPlaylist

const resolveUrl = (uri: string, baseUrl: string): string =>
  new URL(uri, baseUrl).href

/**
 * Parses an RFC 8216 attribute list (`KEY=VALUE,KEY2="QUOTED,VALUE"`).
 */
export const parseAttributeList = (raw: string): Record<string, string> => {
  const attrs: Record<string, string> = {}
  let i = 0
  const len = raw.length

  while (i < len) {
    while (i < len && (raw[i] === ' ' || raw[i] === ',' || raw[i] === '\t')) i++
    const keyStart = i
    while (i < len && raw[i] !== '=' && raw[i] !== ',') i++
    const key = raw.slice(keyStart, i).trim()
    if (!key || i >= len || raw[i] !== '=') break
    i++ // skip '='

    let value: string
    if (raw[i] === '"') {
      i++ // skip opening quote
      const valStart = i
      while (i < len && raw[i] !== '"') i++
      value = raw.slice(valStart, i)
      if (i < len && raw[i] === '"') i++
    } else {
      const valStart = i
      while (i < len && raw[i] !== ',') i++
      value = raw.slice(valStart, i).trim()
    }

    attrs[key] = value
  }

  return attrs
}

const parseByteRange = (
  raw: string,
  prevEndOffset: number
): HlsByteRange | undefined => {
  const [lenStr, offStr] = raw.split('@')
  const length = Number.parseInt(lenStr, 10)
  if (!Number.isFinite(length) || length <= 0) return undefined
  const offset =
    offStr !== undefined ? Number.parseInt(offStr, 10) : prevEndOffset
  if (!Number.isFinite(offset) || offset < 0) return undefined
  return { length, offset }
}

const parseResolution = (
  raw?: string
): { width: number; height: number } | undefined => {
  if (!raw) return undefined
  const match = raw.match(/^(\d+)x(\d+)$/i)
  if (!match) return undefined
  return {
    width: Number.parseInt(match[1], 10),
    height: Number.parseInt(match[2], 10),
  }
}

export const parseHlsPlaylist = (
  text: string,
  baseUrl: string
): Result<ParsedHlsPlaylist, Error> => {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0)

  if (lines.length === 0 || !lines[0].startsWith('#EXTM3U')) {
    return toErrorResult(
      new Error('Invalid HLS playlist: missing #EXTM3U header.')
    )
  }

  const isMaster = lines.some(l => l.startsWith('#EXT-X-STREAM-INF:'))
  if (isMaster) {
    return parseMasterPlaylistLines(lines, baseUrl)
  }

  return parseMediaPlaylistLines(lines, baseUrl)
}

const parseMasterPlaylistLines = (
  lines: string[],
  baseUrl: string
): Result<HlsMasterPlaylist, Error> => {
  const variants: HlsStreamVariant[] = []
  const audioRenditions: HlsAudioRendition[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith('#EXT-X-MEDIA:')) {
      const attrs = parseAttributeList(line.slice('#EXT-X-MEDIA:'.length))
      if (attrs['TYPE'] === 'AUDIO' && attrs['URI'] && attrs['GROUP-ID']) {
        audioRenditions.push({
          groupId: attrs['GROUP-ID'],
          name: attrs['NAME'] ?? '',
          url: resolveUrl(attrs['URI'], baseUrl),
          isDefault: attrs['DEFAULT'] === 'YES',
          isAutoselect: attrs['AUTOSELECT'] === 'YES',
        })
      }
    } else if (line.startsWith('#EXT-X-STREAM-INF:')) {
      const attrs = parseAttributeList(line.slice('#EXT-X-STREAM-INF:'.length))
      // Find next non-comment URI line
      let nextIdx = i + 1
      while (nextIdx < lines.length && lines[nextIdx].startsWith('#')) {
        nextIdx++
      }
      if (nextIdx >= lines.length) continue

      const bandwidth = Number.parseInt(attrs['BANDWIDTH'] ?? '0', 10)
      const averageBandwidth = attrs['AVERAGE-BANDWIDTH']
        ? Number.parseInt(attrs['AVERAGE-BANDWIDTH'], 10)
        : undefined
      variants.push({
        url: resolveUrl(lines[nextIdx], baseUrl),
        bandwidth: Number.isFinite(bandwidth) ? bandwidth : 0,
        ...(averageBandwidth !== undefined && Number.isFinite(averageBandwidth)
          ? { averageBandwidth }
          : {}),
        ...(attrs['RESOLUTION']
          ? { resolution: parseResolution(attrs['RESOLUTION']) }
          : {}),
        ...(attrs['CODECS'] ? { codecs: attrs['CODECS'] } : {}),
        ...(attrs['AUDIO'] ? { audioGroupId: attrs['AUDIO'] } : {}),
      })
      i = nextIdx
    }
  }

  if (variants.length === 0) {
    return toErrorResult(
      new Error('HLS master playlist contains no stream variants.')
    )
  }

  return toSuccessResult({
    kind: 'master',
    variants,
    audioRenditions,
  })
}

const parseMediaPlaylistLines = (
  lines: string[],
  baseUrl: string
): Result<HlsMediaPlaylist, Error> => {
  let initMap: HlsInitMap | undefined
  const segments: HlsSegment[] = []
  let pendingDuration: number | undefined
  let pendingByteRange: HlsByteRange | undefined
  let lastByteRangeEnd = 0

  for (const line of lines) {
    if (line.startsWith('#EXT-X-KEY:')) {
      const attrs = parseAttributeList(line.slice('#EXT-X-KEY:'.length))
      const method = attrs['METHOD']
      if (method && method !== 'NONE') {
        return toErrorResult(
          new Error(`Encrypted HLS stream (METHOD=${method}) is not supported.`)
        )
      }
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const attrs = parseAttributeList(line.slice('#EXT-X-MAP:'.length))
      if (attrs['URI']) {
        const byteRange = attrs['BYTERANGE']
          ? parseByteRange(attrs['BYTERANGE'], 0)
          : undefined
        initMap = {
          url: resolveUrl(attrs['URI'], baseUrl),
          ...(byteRange ? { byteRange } : {}),
        }
      }
    } else if (line.startsWith('#EXTINF:')) {
      const durationStr = line.slice('#EXTINF:'.length).split(',')[0]
      const duration = Number.parseFloat(durationStr)
      pendingDuration = Number.isFinite(duration) ? duration : 0
    } else if (line.startsWith('#EXT-X-BYTERANGE:')) {
      const range = parseByteRange(
        line.slice('#EXT-X-BYTERANGE:'.length).trim(),
        lastByteRangeEnd
      )
      if (range) {
        pendingByteRange = range
        lastByteRangeEnd = range.offset + range.length
      }
    } else if (!line.startsWith('#')) {
      segments.push({
        url: resolveUrl(line, baseUrl),
        duration: pendingDuration ?? 0,
        ...(pendingByteRange ? { byteRange: pendingByteRange } : {}),
      })
      pendingDuration = undefined
      pendingByteRange = undefined
    }
  }

  if (segments.length === 0) {
    return toErrorResult(
      new Error('HLS media playlist contains no media segments.')
    )
  }

  return toSuccessResult({
    kind: 'media',
    ...(initMap ? { initMap } : {}),
    segments,
  })
}

export const selectBestHlsStream = (
  master: HlsMasterPlaylist
): { variant: HlsStreamVariant; audio?: HlsAudioRendition } => {
  const bestVariant = master.variants.reduce((best, curr) => {
    const currScore = curr.bandwidth || curr.averageBandwidth || 0
    const bestScore = best.bandwidth || best.averageBandwidth || 0
    return currScore > bestScore ? curr : best
  })

  if (!bestVariant.audioGroupId) {
    return { variant: bestVariant }
  }

  const candidates = master.audioRenditions.filter(
    r => r.groupId === bestVariant.audioGroupId
  )
  const audio =
    candidates.find(r => r.isDefault) ??
    candidates.find(r => r.isAutoselect) ??
    candidates[0]

  return { variant: bestVariant, ...(audio ? { audio } : {}) }
}
