/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { isErrorResult, toErrorResult } from '#utils/result'
import { demuxFmp4Stream } from './fmp4Demuxer'
import { muxMp4 } from './mp4Muxer'
import { demuxMpegTsSegments } from './mpegTsDemuxer'
import type { DemuxedTracks } from './types'

export type HlsStreamInput = {
  initSegment?: Uint8Array
  segments: Uint8Array[]
}

export type HlsRemuxInput = {
  primary: HlsStreamInput
  audio?: HlsStreamInput
}

const isIsoBmffSegment = (bytes: Uint8Array): boolean => {
  if (bytes.length < 8) return false
  const fourCC = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7])
  return (
    fourCC === 'ftyp' ||
    fourCC === 'moof' ||
    fourCC === 'styp' ||
    fourCC === 'moov'
  )
}

const demuxStream = (stream: HlsStreamInput): Result<DemuxedTracks, Error> => {
  if (stream.segments.length === 0) {
    return toErrorResult(new Error('HLS stream contains no segments to remux.'))
  }

  if (stream.initSegment) {
    return demuxFmp4Stream(stream.initSegment, stream.segments)
  }

  if (isIsoBmffSegment(stream.segments[0])) {
    return demuxFmp4Stream(stream.segments[0], stream.segments.slice(1))
  }

  return demuxMpegTsSegments(stream.segments)
}

export const remuxHlsToMp4 = (
  input: HlsRemuxInput
): Result<Uint8Array, Error> => {
  const primaryResult = demuxStream(input.primary)
  if (isErrorResult(primaryResult)) return primaryResult

  let tracks: DemuxedTracks = { ...primaryResult.value }

  if (input.audio && input.audio.segments.length > 0) {
    const audioResult = demuxStream(input.audio)
    if (isErrorResult(audioResult)) return audioResult
    if (audioResult.value.audio) {
      tracks = {
        ...tracks,
        audio: audioResult.value.audio,
      }
    }
  }

  return muxMp4(tracks)
}
