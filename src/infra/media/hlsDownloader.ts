/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import {
  type HlsByteRange,
  type HlsMediaPlaylist,
  type ParsedHlsPlaylist,
  parseHlsPlaylist,
  selectBestHlsStream,
} from '#domain/media/hls/playlistParser'
import { type HlsStreamInput, remuxHlsToMp4 } from '#domain/media/hls/remuxHls'
import { isErrorResult, toErrorResult, toSuccessResult } from '#utils/result'
import { MediaFetchError } from './mediaFetchError'

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export type HlsDownloaderOptions = {
  fetchFn?: FetchLike
  concurrency?: number
  maxRetries?: number
  retryDelayMs?: number
  bitrateUpgradeRatio?: number
}

export type InspectedHlsPlaylist = {
  playlist: ParsedHlsPlaylist
  bestBandwidth?: number
}

const DEFAULT_CONCURRENCY = 4
const DEFAULT_MAX_RETRIES = 3
const DEFAULT_RETRY_DELAY_MS = 200
export const DEFAULT_HLS_UPGRADE_RATIO = 1.2

const NON_RETRYABLE_HLS_HTTP_STATUSES = new Set<number>([401, 403, 404, 410])

const sleep = (ms: number): Promise<void> =>
  ms <= 0 ? Promise.resolve() : new Promise(resolve => setTimeout(resolve, ms))

export const shouldUpgradeToHls = (
  hlsBandwidth: number | undefined,
  mp4Bitrate: number | undefined,
  ratio = DEFAULT_HLS_UPGRADE_RATIO
): boolean => {
  if (mp4Bitrate === undefined) return true
  if (hlsBandwidth === undefined || hlsBandwidth <= 0) return false
  return hlsBandwidth > mp4Bitrate * ratio
}

export class HlsDownloader {
  private readonly fetchFn: FetchLike
  private readonly concurrency: number
  private readonly maxRetries: number
  private readonly retryDelayMs: number
  readonly bitrateUpgradeRatio: number

  constructor(options: HlsDownloaderOptions = {}) {
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init))
    this.concurrency = options.concurrency ?? DEFAULT_CONCURRENCY
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS
    this.bitrateUpgradeRatio =
      options.bitrateUpgradeRatio ?? DEFAULT_HLS_UPGRADE_RATIO
  }

  async inspectPlaylist(
    hlsUrl: string
  ): AsyncResult<InspectedHlsPlaylist, Error> {
    const textResult = await this.fetchTextWithRetry(hlsUrl)
    if (isErrorResult(textResult)) return textResult

    const parsed = parseHlsPlaylist(textResult.value, hlsUrl)
    if (isErrorResult(parsed)) return parsed

    if (parsed.value.kind === 'master') {
      const { variant } = selectBestHlsStream(parsed.value)
      return toSuccessResult({
        playlist: parsed.value,
        bestBandwidth: variant.bandwidth || variant.averageBandwidth,
      })
    }

    return toSuccessResult({ playlist: parsed.value })
  }

  async downloadAndRemux(
    hlsUrl: string,
    preloaded?: ParsedHlsPlaylist
  ): AsyncResult<Uint8Array, Error> {
    const rootPlaylistResult = preloaded
      ? toSuccessResult(preloaded)
      : await this.inspectPlaylist(hlsUrl).then(r =>
          isErrorResult(r) ? r : toSuccessResult(r.value.playlist)
        )
    if (isErrorResult(rootPlaylistResult)) return rootPlaylistResult

    let primaryMediaPlaylist: HlsMediaPlaylist
    let audioMediaPlaylist: HlsMediaPlaylist | undefined

    if (rootPlaylistResult.value.kind === 'master') {
      const { variant, audio } = selectBestHlsStream(rootPlaylistResult.value)
      const primaryResult = await this.fetchMediaPlaylist(variant.url)
      if (isErrorResult(primaryResult)) return primaryResult
      primaryMediaPlaylist = primaryResult.value

      if (audio) {
        const audioResult = await this.fetchMediaPlaylist(audio.url)
        if (isErrorResult(audioResult)) return audioResult
        audioMediaPlaylist = audioResult.value
      }
    } else {
      primaryMediaPlaylist = rootPlaylistResult.value
    }

    const primaryStreamResult =
      await this.downloadMediaStream(primaryMediaPlaylist)
    if (isErrorResult(primaryStreamResult)) return primaryStreamResult

    let audioStream: HlsStreamInput | undefined
    if (audioMediaPlaylist) {
      const audioStreamResult =
        await this.downloadMediaStream(audioMediaPlaylist)
      if (isErrorResult(audioStreamResult)) return audioStreamResult
      audioStream = audioStreamResult.value
    }

    return remuxHlsToMp4({
      primary: primaryStreamResult.value,
      ...(audioStream ? { audio: audioStream } : {}),
    })
  }

  private async fetchMediaPlaylist(
    url: string
  ): AsyncResult<HlsMediaPlaylist, Error> {
    const textResult = await this.fetchTextWithRetry(url)
    if (isErrorResult(textResult)) return textResult

    const parsed = parseHlsPlaylist(textResult.value, url)
    if (isErrorResult(parsed)) return parsed
    if (parsed.value.kind !== 'media') {
      return toErrorResult(
        new Error(`Expected HLS media playlist at ${url}, got master playlist.`)
      )
    }

    return toSuccessResult(parsed.value)
  }

  private async downloadMediaStream(
    playlist: HlsMediaPlaylist
  ): AsyncResult<HlsStreamInput, Error> {
    let initSegment: Uint8Array | undefined
    if (playlist.initMap) {
      const initResult = await this.fetchBytesWithRetry(
        playlist.initMap.url,
        playlist.initMap.byteRange
      )
      if (isErrorResult(initResult)) return initResult
      initSegment = initResult.value
    }

    const segments = new Array<Uint8Array>(playlist.segments.length)
    let nextIndex = 0
    let firstError: Error | undefined

    const worker = async () => {
      while (firstError === undefined) {
        const idx = nextIndex++
        if (idx >= playlist.segments.length) return
        const seg = playlist.segments[idx]
        const result = await this.fetchBytesWithRetry(seg.url, seg.byteRange)
        if (isErrorResult(result)) {
          firstError ??= result.error
          return
        }
        segments[idx] = result.value
      }
    }

    const workerCount = Math.min(this.concurrency, playlist.segments.length)
    await Promise.all(Array.from({ length: workerCount }, () => worker()))

    if (firstError) return toErrorResult(firstError)

    return toSuccessResult({
      ...(initSegment ? { initSegment } : {}),
      segments,
    })
  }

  private async fetchTextWithRetry(url: string): AsyncResult<string, Error> {
    let lastError: Error = new MediaFetchError({
      message: `Failed to fetch HLS playlist: ${url}`,
      url,
      isNetworkError: true,
    })
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        const response = await this.fetchFn(url)
        if (!response.ok) {
          const httpError = new MediaFetchError({
            message: `HTTP ${response.status} fetching HLS playlist: ${url}`,
            url,
            httpStatus: response.status,
            isNetworkError: false,
          })
          if (NON_RETRYABLE_HLS_HTTP_STATUSES.has(response.status)) {
            return toErrorResult(httpError)
          }
          throw httpError
        }
        return toSuccessResult(await response.text())
      } catch (err) {
        lastError =
          err instanceof MediaFetchError
            ? err
            : new MediaFetchError({
                message: err instanceof Error ? err.message : String(err),
                url,
                isNetworkError: true,
                cause: err,
              })
        if (attempt + 1 < this.maxRetries) {
          await sleep(this.retryDelayMs * (attempt + 1))
        }
      }
    }
    return toErrorResult(lastError)
  }

  private async fetchBytesWithRetry(
    url: string,
    byteRange?: HlsByteRange
  ): AsyncResult<Uint8Array, Error> {
    const headers: Record<string, string> = {}
    if (byteRange) {
      const end = byteRange.offset + byteRange.length - 1
      headers['Range'] = `bytes=${byteRange.offset}-${end}`
    }

    let lastError: Error = new MediaFetchError({
      message: `Failed to fetch HLS segment: ${url}`,
      url,
      isNetworkError: true,
    })
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        const response = await this.fetchFn(
          url,
          byteRange ? { headers } : undefined
        )
        if (!response.ok) {
          const httpError = new MediaFetchError({
            message: `HTTP ${response.status} fetching HLS segment: ${url}`,
            url,
            httpStatus: response.status,
            isNetworkError: false,
          })
          if (NON_RETRYABLE_HLS_HTTP_STATUSES.has(response.status)) {
            return toErrorResult(httpError)
          }
          throw httpError
        }
        const buf = await response.arrayBuffer()
        if (buf.byteLength === 0) {
          throw new MediaFetchError({
            message: `Empty HLS segment received: ${url}`,
            url,
            isNetworkError: true,
          })
        }
        return toSuccessResult(new Uint8Array(buf))
      } catch (err) {
        lastError =
          err instanceof MediaFetchError
            ? err
            : new MediaFetchError({
                message: err instanceof Error ? err.message : String(err),
                url,
                isNetworkError: true,
                cause: err,
              })
        if (attempt + 1 < this.maxRetries) {
          await sleep(this.retryDelayMs * (attempt + 1))
        }
      }
    }
    return toErrorResult(lastError)
  }
}
