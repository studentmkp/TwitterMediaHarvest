/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { crc32 } from './crc32'
import { buildXmpPacket } from './xmpPacket'

const PNG_SIGNATURE = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
])
const textEncoder = new TextEncoder()
const ITXT_TYPE = textEncoder.encode('iTXt')
const XMP_KEYWORD_PREFIX = textEncoder.encode('XML:com.adobe.xmp\0')

const matchesBytes = (
  data: Uint8Array,
  offset: number,
  expected: Uint8Array
): boolean => {
  if (offset + expected.length > data.length) return false
  for (let i = 0; i < expected.length; i++) {
    if (data[offset + i] !== expected[i]) return false
  }
  return true
}

const readUint32BE = (bytes: Uint8Array, offset: number): number =>
  ((bytes[offset] << 24) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]) >>>
  0

const readChunkType = (bytes: Uint8Array, offset: number): string =>
  String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3]
  )

const buildXmpItxtChunk = (xmpPacket: Uint8Array): Uint8Array => {
  // iTXt layout: keyword\0 + compressionFlag(0) + compressionMethod(0) + languageTag\0 + translatedKeyword\0 + text
  const header = new Uint8Array(XMP_KEYWORD_PREFIX.length + 4)
  header.set(XMP_KEYWORD_PREFIX, 0)
  // Next 4 bytes remain 0x00: compressionFlag=0, compressionMethod=0, empty lang\0, empty translated\0

  const dataLength = header.length + xmpPacket.length
  const chunk = new Uint8Array(4 + 4 + dataLength + 4)
  const view = new DataView(chunk.buffer)

  view.setUint32(0, dataLength, false)
  chunk.set(ITXT_TYPE, 4)
  chunk.set(header, 8)
  chunk.set(xmpPacket, 8 + header.length)

  const checksum = crc32(ITXT_TYPE, header, xmpPacket)
  view.setUint32(8 + dataLength, checksum, false)

  return chunk
}

export const injectPngMetadata = (
  bytes: Uint8Array,
  metadata: MediaMetadata
): Result<Uint8Array, Error> => {
  if (bytes.length < 8 || !matchesBytes(bytes, 0, PNG_SIGNATURE)) {
    return toErrorResult(new Error('Invalid PNG signature.'))
  }

  const chunks: { type: string; raw: Uint8Array }[] = []
  let pos = 8
  let hasIend = false

  while (pos < bytes.length) {
    if (pos + 12 > bytes.length) {
      return toErrorResult(new Error('Truncated PNG chunk header.'))
    }

    const dataLength = readUint32BE(bytes, pos)
    const chunkType = readChunkType(bytes, pos + 4)
    const chunkEnd = pos + 12 + dataLength

    if (chunkEnd > bytes.length) {
      return toErrorResult(
        new Error(`Truncated PNG chunk "${chunkType}" at offset ${pos}.`)
      )
    }

    const isExistingXmpItxt =
      chunkType === 'iTXt' && matchesBytes(bytes, pos + 8, XMP_KEYWORD_PREFIX)

    if (!isExistingXmpItxt) {
      chunks.push({ type: chunkType, raw: bytes.subarray(pos, chunkEnd) })
    }

    pos = chunkEnd
    if (chunkType === 'IEND') {
      hasIend = true
      break
    }
  }

  if (chunks.length === 0 || chunks[0].type !== 'IHDR') {
    return toErrorResult(new Error('Invalid PNG: missing IHDR first chunk.'))
  }

  if (!hasIend) {
    return toErrorResult(new Error('Invalid PNG: missing IEND chunk.'))
  }

  const xmpChunk = buildXmpItxtChunk(buildXmpPacket(metadata))
  const parts: Uint8Array[] = [
    PNG_SIGNATURE,
    chunks[0].raw, // IHDR
    xmpChunk, // iTXt right after IHDR, before IDAT
    ...chunks.slice(1).map(c => c.raw),
  ]

  const totalLength = parts.reduce((sum, part) => sum + part.byteLength, 0)
  const output = new Uint8Array(totalLength)
  let writePos = 0
  for (const part of parts) {
    output.set(part, writePos)
    writePos += part.byteLength
  }

  return toSuccessResult(output)
}
