/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import {
  type ExpectedMediaKind,
  mimeTypeForFormat,
  validateMediaBytes,
} from '#domain/media/magicBytes'
import { injectMediaMetadata } from '#domain/media/metadata/injectMetadata'
import type { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { isErrorResult, toErrorResult, toSuccessResult } from '#utils/result'
import {
  type FetchLike,
  HlsDownloader,
  shouldUpgradeToHls,
} from './hlsDownloader'
import { MediaFetchError } from './mediaFetchError'

export type MediaPipelineRequest = {
  url: string
  mediaType?: 'image' | 'thumbnail' | 'video'
  hlsUrl?: string
  mp4Bitrate?: number
  metadata?: MediaMetadata
  embedMetadata: boolean
}

export type ProcessedMedia = {
  bytes: Uint8Array
  mimeType: string
  metadataInjected: boolean
  remuxedFromHls: boolean
}

export interface IMediaPipeline {
  process(request: MediaPipelineRequest): AsyncResult<ProcessedMedia, Error>
}

export type MediaPipelineDeps = {
  fetchFn?: FetchLike
  hlsDownloader?: HlsDownloader
  warn?: (message: string, error?: unknown) => void
}

const isM3u8Url = (url: string): boolean => {
  try {
    return new URL(url).pathname.toLowerCase().endsWith('.m3u8')
  } catch {
    return url.toLowerCase().includes('.m3u8')
  }
}

const expectedKindFromMediaType = (
  mediaType?: 'image' | 'thumbnail' | 'video'
): ExpectedMediaKind | undefined => {
  if (!mediaType) return undefined
  return mediaType === 'video' ? 'video' : 'image'
}

export class MediaPipeline implements IMediaPipeline {
  private readonly fetchFn: FetchLike
  private readonly hlsDownloader: HlsDownloader
  private readonly warn: (message: string, error?: unknown) => void

  constructor(deps: MediaPipelineDeps = {}) {
    this.fetchFn = deps.fetchFn ?? ((input, init) => fetch(input, init))
    this.hlsDownloader =
      deps.hlsDownloader ?? new HlsDownloader({ fetchFn: this.fetchFn })
    this.warn =
      deps.warn ??
      ((msg, err) => {
        // eslint-disable-next-line no-console
        console.warn(`[MediaPipeline] ${msg}`, err)
      })
  }

  async process(
    request: MediaPipelineRequest
  ): AsyncResult<ProcessedMedia, Error> {
    const acquired = await this.acquireBytes(request)
    if (isErrorResult(acquired)) return acquired

    const { bytes: rawBytes, remuxedFromHls } = acquired.value
    const expectedKind = expectedKindFromMediaType(request.mediaType)
    const validation = validateMediaBytes(rawBytes, expectedKind)
    if (isErrorResult(validation)) return validation

    const format = validation.value
    const mimeType = mimeTypeForFormat(format)

    if (!request.embedMetadata || !request.metadata) {
      return toSuccessResult({
        bytes: rawBytes,
        mimeType,
        metadataInjected: false,
        remuxedFromHls,
      })
    }

    try {
      const injected = injectMediaMetadata(rawBytes, format, request.metadata)
      if (isErrorResult(injected)) {
        this.warn(
          `Metadata injection failed for ${format}; falling back to original bytes.`,
          injected.error
        )
        return toSuccessResult({
          bytes: rawBytes,
          mimeType,
          metadataInjected: false,
          remuxedFromHls,
        })
      }

      return toSuccessResult({
        bytes: injected.value,
        mimeType,
        metadataInjected: injected.value !== rawBytes,
        remuxedFromHls,
      })
    } catch (error) {
      this.warn(
        `Unexpected error during ${format} metadata injection; falling back to original bytes.`,
        error
      )
      return toSuccessResult({
        bytes: rawBytes,
        mimeType,
        metadataInjected: false,
        remuxedFromHls,
      })
    }
  }

  private async acquireBytes(
    request: MediaPipelineRequest
  ): AsyncResult<{ bytes: Uint8Array; remuxedFromHls: boolean }, Error> {
    const hlsOnly =
      Boolean(request.hlsUrl && request.url === request.hlsUrl) ||
      isM3u8Url(request.url)

    if (hlsOnly) {
      const hlsResult = await this.hlsDownloader.downloadAndRemux(
        request.hlsUrl ?? request.url
      )
      if (isErrorResult(hlsResult)) return hlsResult
      return toSuccessResult({ bytes: hlsResult.value, remuxedFromHls: true })
    }

    // Progressive MP4 with an accompanying HLS playlist: upgrade if HLS bitrate is significantly higher
    if (request.hlsUrl && request.mediaType === 'video') {
      const inspected = await this.hlsDownloader.inspectPlaylist(request.hlsUrl)
      if (
        !isErrorResult(inspected) &&
        shouldUpgradeToHls(
          inspected.value.bestBandwidth,
          request.mp4Bitrate,
          this.hlsDownloader.bitrateUpgradeRatio
        )
      ) {
        const hlsResult = await this.hlsDownloader.downloadAndRemux(
          request.hlsUrl,
          inspected.value.playlist
        )
        if (!isErrorResult(hlsResult)) {
          return toSuccessResult({
            bytes: hlsResult.value,
            remuxedFromHls: true,
          })
        }
        this.warn(
          'High-bitrate HLS remux failed; falling back to progressive MP4.',
          hlsResult.error
        )
      }
    }

    const directResult = await this.fetchDirectBytes(request.url)
    if (isErrorResult(directResult)) return directResult
    return toSuccessResult({ bytes: directResult.value, remuxedFromHls: false })
  }

  private async fetchDirectBytes(url: string): AsyncResult<Uint8Array, Error> {
    try {
      const response = await this.fetchFn(url)
      if (!response.ok) {
        return toErrorResult(
          new MediaFetchError({
            message: `Failed to fetch media (${response.status}): ${url}`,
            url,
            httpStatus: response.status,
            isNetworkError: false,
          })
        )
      }
      const buffer = await response.arrayBuffer()
      return toSuccessResult(new Uint8Array(buffer))
    } catch (error) {
      return toErrorResult(
        error instanceof MediaFetchError
          ? error
          : new MediaFetchError({
              message: error instanceof Error ? error.message : String(error),
              url,
              isNetworkError: true,
              cause: error,
            })
      )
    }
  }
}
