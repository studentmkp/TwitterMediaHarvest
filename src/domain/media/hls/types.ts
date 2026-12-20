/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

export type MediaSample = {
  /** Raw elementary stream payload (AVCC length-prefixed NALUs for video, raw AAC frame for audio). */
  data: Uint8Array
  /** Sample duration in track timescale units. */
  duration: number
  /** Composition time offset (PTS - DTS) in track timescale units. */
  cts: number
  /** True for video keyframes (IDR / sync samples) or all audio frames. */
  isKeyFrame: boolean
}

export type VideoTrackData = {
  timescale: number
  width: number
  height: number
  /** Either raw `stsd` sample entry box bytes (from fMP4 init segment) or H.264 SPS/PPS for building `avc1`+`avcC`. */
  sampleEntryBox?: Uint8Array
  sps?: Uint8Array[]
  pps?: Uint8Array[]
  samples: MediaSample[]
}

export type AudioTrackData = {
  timescale: number
  sampleRate: number
  channelCount: number
  /** Either raw `stsd` sample entry box bytes (from fMP4 init segment) or AAC AudioSpecificConfig for building `mp4a`+`esds`. */
  sampleEntryBox?: Uint8Array
  audioSpecificConfig?: Uint8Array
  samples: MediaSample[]
}

export type DemuxedTracks = {
  video?: VideoTrackData
  audio?: AudioTrackData
}
