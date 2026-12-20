/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { toSuccessResult } from '#utils/result'
import type { MediaContainerFormat } from '../magicBytes'
import { injectJpegMetadata } from './jpegMetadata'
import { injectMp4Metadata } from './mp4Metadata'
import { injectPngMetadata } from './pngMetadata'

export const injectMediaMetadata = (
  bytes: Uint8Array,
  format: MediaContainerFormat,
  metadata: MediaMetadata
): Result<Uint8Array, Error> => {
  switch (format) {
    case 'jpeg':
      return injectJpegMetadata(bytes, metadata)
    case 'png':
      return injectPngMetadata(bytes, metadata)
    case 'mp4':
      return injectMp4Metadata(bytes, metadata)
    case 'webp':
    case 'gif':
      return toSuccessResult(bytes)
  }
}
