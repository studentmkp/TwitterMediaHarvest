/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { ValueObject } from './base'
import type { MediaMetadata } from './mediaMetadata'

export type DownloadTargetProps = {
  url: string
  filename: string
  assetKey?: string
  mediaType?: 'image' | 'thumbnail' | 'video'
  hlsUrl?: string
  mp4Bitrate?: number
  metadata?: MediaMetadata
}

export class DownloadTarget extends ValueObject<DownloadTargetProps> {}
