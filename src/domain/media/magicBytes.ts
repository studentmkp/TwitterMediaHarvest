/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { toErrorResult, toSuccessResult } from '#utils/result'

export type MediaContainerFormat = 'jpeg' | 'png' | 'mp4' | 'webp' | 'gif'

export type ExpectedMediaKind = 'image' | 'video'

export class EmptyMediaError extends Error {
  constructor(message = 'Downloaded media payload is empty (0 bytes).') {
    super(message)
    this.name = 'EmptyMediaError'
  }
}

export class InvalidMediaSignatureError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidMediaSignatureError'
  }
}

export type MediaValidationError = EmptyMediaError | InvalidMediaSignatureError

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const

const readUint32BE = (bytes: Uint8Array, offset: number): number =>
  ((bytes[offset] << 24) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]) >>>
  0

const matchesAscii = (
  bytes: Uint8Array,
  offset: number,
  ascii: string
): boolean => {
  if (offset + ascii.length > bytes.length) return false
  for (let i = 0; i < ascii.length; i++) {
    if (bytes[offset + i] !== ascii.charCodeAt(i)) return false
  }
  return true
}

export const detectMediaFormat = (
  bytes: Uint8Array
): MediaContainerFormat | undefined => {
  // JPEG: FF D8 FF
  if (
    bytes.length >= 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return 'jpeg'
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (bytes.length >= 8) {
    let isPng = true
    for (let i = 0; i < PNG_SIGNATURE.length; i++) {
      if (bytes[i] !== PNG_SIGNATURE[i]) {
        isPng = false
        break
      }
    }
    if (isPng) return 'png'
  }

  // MP4 / ISO-BMFF: [4-byte box size]['ftyp']
  if (bytes.length >= 12 && matchesAscii(bytes, 4, 'ftyp')) {
    const boxSize = readUint32BE(bytes, 0)
    if (
      (boxSize >= 12 && boxSize <= bytes.length) ||
      (boxSize === 1 && bytes.length >= 16) ||
      boxSize === 0
    ) {
      return 'mp4'
    }
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    matchesAscii(bytes, 0, 'RIFF') &&
    matchesAscii(bytes, 8, 'WEBP')
  ) {
    return 'webp'
  }

  // GIF: GIF87a or GIF89a
  if (
    bytes.length >= 6 &&
    (matchesAscii(bytes, 0, 'GIF89a') || matchesAscii(bytes, 0, 'GIF87a'))
  ) {
    return 'gif'
  }

  return undefined
}

const isCompatibleWithExpectedKind = (
  format: MediaContainerFormat,
  expectedKind?: ExpectedMediaKind
): boolean => {
  if (!expectedKind) return true
  if (expectedKind === 'video') return format === 'mp4'
  return format !== 'mp4'
}

export const validateMediaBytes = (
  bytes: Uint8Array,
  expectedKind?: ExpectedMediaKind
): Result<MediaContainerFormat, MediaValidationError> => {
  if (bytes.byteLength === 0) {
    return toErrorResult(new EmptyMediaError())
  }

  const format = detectMediaFormat(bytes)
  if (!format) {
    return toErrorResult(
      new InvalidMediaSignatureError(
        `Unrecognized or corrupt media magic bytes (${bytes.byteLength} bytes).`
      )
    )
  }

  if (!isCompatibleWithExpectedKind(format, expectedKind)) {
    return toErrorResult(
      new InvalidMediaSignatureError(
        `Media format "${format}" does not match expected kind "${expectedKind}".`
      )
    )
  }

  return toSuccessResult(format)
}

export const mimeTypeForFormat = (format: MediaContainerFormat): string => {
  switch (format) {
    case 'jpeg':
      return 'image/jpeg'
    case 'png':
      return 'image/png'
    case 'mp4':
      return 'video/mp4'
    case 'webp':
      return 'image/webp'
    case 'gif':
      return 'image/gif'
  }
}
