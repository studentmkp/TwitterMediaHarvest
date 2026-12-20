/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { buildXmpPacket } from './xmpPacket'

const textEncoder = new TextEncoder()

const XMP_NAMESPACE_BYTES = textEncoder.encode('http://ns.adobe.com/xap/1.0/\0')
const EXIF_HEADER_BYTES = textEncoder.encode('Exif\0\0')

// APP1 max segment payload = 65535 - 2 (length field) - 29 (XMP namespace)
const MAX_JPEG_XMP_BYTES = 65535 - 2 - XMP_NAMESPACE_BYTES.byteLength

const startsWithBytes = (
  data: Uint8Array,
  offset: number,
  prefix: Uint8Array
): boolean => {
  if (offset + prefix.length > data.length) return false
  for (let i = 0; i < prefix.length; i++) {
    if (data[offset + i] !== prefix[i]) return false
  }
  return true
}

const formatExifDateUtc = (date: Date): string => {
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${date.getUTCFullYear()}:${pad(date.getUTCMonth() + 1)}:${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
}

/**
 * Builds a minimal valid big-endian TIFF/EXIF APP1 segment containing
 * DateTimeOriginal (0x9003), CreateDate (0x9004), OffsetTimeOriginal (0x9011),
 * and OffsetTimeDigitized (0x9012) in UTC.
 */
const buildMinimalExifApp1Segment = (
  createdAt: Date
): Uint8Array | undefined => {
  if (Number.isNaN(createdAt.getTime())) return undefined

  const dateStr = formatExifDateUtc(createdAt) + '\0' // 20 bytes
  const offsetStr = '+00:00\0' // 7 bytes
  const dateBytes = textEncoder.encode(dateStr)
  const offsetBytes = textEncoder.encode(offsetStr)

  // Layout inside TIFF payload (offsets relative to TIFF start):
  // 0..7:   TIFF Header: 'MM' (0x4D4D), 0x002A, IFD0 offset = 8
  // 8..25:  IFD0: count=1 (2B), entry 0x8769 ExifIFDPointer (12B), nextIFD=0 (4B) -> 18B (ends at 26)
  // 26..79: ExifIFD: count=4 (2B), 4 entries * 12B (48B), nextIFD=0 (4B) -> 54B (ends at 80)
  // 80..99:  dateStr (20B) -> used for 0x9003 & 0x9004
  // 100..106: offsetStr (7B) -> used for 0x9011 & 0x9012
  const exifIfdOffset = 26
  const dateValueOffset = 80
  const offsetValueOffset = dateValueOffset + dateBytes.length
  const tiffSize = offsetValueOffset + offsetBytes.length

  const payloadSize = EXIF_HEADER_BYTES.length + tiffSize
  const segmentLength = payloadSize + 2
  const segment = new Uint8Array(2 + segmentLength)
  const view = new DataView(segment.buffer)

  // APP1 marker + length
  segment[0] = 0xff
  segment[1] = 0xe1
  view.setUint16(2, segmentLength, false)
  segment.set(EXIF_HEADER_BYTES, 4)

  const tiffStart = 4 + EXIF_HEADER_BYTES.length
  // Big-endian TIFF header
  segment[tiffStart] = 0x4d // 'M'
  segment[tiffStart + 1] = 0x4d // 'M'
  view.setUint16(tiffStart + 2, 0x002a, false)
  view.setUint32(tiffStart + 4, 8, false)

  // IFD0: 1 entry (ExifIFDPointer)
  let p = tiffStart + 8
  view.setUint16(p, 1, false)
  p += 2
  // Tag 0x8769, Type LONG (4), Count 1, Value = exifIfdOffset
  view.setUint16(p, 0x8769, false)
  view.setUint16(p + 2, 4, false)
  view.setUint32(p + 4, 1, false)
  view.setUint32(p + 8, exifIfdOffset, false)
  p += 12
  view.setUint32(p, 0, false) // next IFD = 0
  p += 4

  // ExifIFD: 4 entries (sorted by tag ascending per TIFF spec)
  view.setUint16(p, 4, false)
  p += 2

  const writeAsciiEntry = (tag: number, count: number, valueOffset: number) => {
    view.setUint16(p, tag, false)
    view.setUint16(p + 2, 2, false) // ASCII
    view.setUint32(p + 4, count, false)
    view.setUint32(p + 8, valueOffset, false)
    p += 12
  }

  writeAsciiEntry(0x9003, dateBytes.length, dateValueOffset) // DateTimeOriginal
  writeAsciiEntry(0x9004, dateBytes.length, dateValueOffset) // CreateDate
  writeAsciiEntry(0x9011, offsetBytes.length, offsetValueOffset) // OffsetTimeOriginal
  writeAsciiEntry(0x9012, offsetBytes.length, offsetValueOffset) // OffsetTimeDigitized

  view.setUint32(p, 0, false) // next IFD = 0

  segment.set(dateBytes, tiffStart + dateValueOffset)
  segment.set(offsetBytes, tiffStart + offsetValueOffset)

  return segment
}

const buildXmpApp1Segment = (xmpPacket: Uint8Array): Uint8Array => {
  const segmentLength = 2 + XMP_NAMESPACE_BYTES.length + xmpPacket.length
  const segment = new Uint8Array(2 + segmentLength)
  const view = new DataView(segment.buffer)

  segment[0] = 0xff
  segment[1] = 0xe1
  view.setUint16(2, segmentLength, false)
  segment.set(XMP_NAMESPACE_BYTES, 4)
  segment.set(xmpPacket, 4 + XMP_NAMESPACE_BYTES.length)

  return segment
}

const isStandaloneMarker = (marker: number): boolean =>
  marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)

export const injectJpegMetadata = (
  bytes: Uint8Array,
  metadata: MediaMetadata
): Result<Uint8Array, Error> => {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return toErrorResult(new Error('Invalid JPEG header: missing SOI marker.'))
  }

  const xmpPacket = buildXmpPacket(metadata, { maxBytes: MAX_JPEG_XMP_BYTES })
  if (xmpPacket.byteLength > MAX_JPEG_XMP_BYTES) {
    return toErrorResult(
      new Error('XMP payload exceeds JPEG APP1 maximum size.')
    )
  }

  // Parse segments from offset 2 until SOS (0xFF 0xDA)
  const leadingSegments: Uint8Array[] = []
  const trailingHeaderSegments: Uint8Array[] = []
  let hasExif = false
  let pastLeadingApp = false
  let pos = 2
  let sosOffset = -1

  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) {
      return toErrorResult(
        new Error(
          `Unexpected byte 0x${bytes[pos].toString(16)} at offset ${pos}.`
        )
      )
    }

    // Skip fill 0xFF bytes
    let markerPos = pos + 1
    while (markerPos < bytes.length && bytes[markerPos] === 0xff) {
      markerPos++
    }
    if (markerPos >= bytes.length) {
      return toErrorResult(new Error('Truncated JPEG marker.'))
    }

    const marker = bytes[markerPos]
    const segmentStart = pos

    if (marker === 0xda) {
      // SOS: rest of file is scan data + EOI
      sosOffset = segmentStart
      break
    }

    if (marker === 0xd9) {
      // EOI reached before SOS
      sosOffset = segmentStart
      break
    }

    if (isStandaloneMarker(marker)) {
      const seg = bytes.subarray(segmentStart, markerPos + 1)
      pastLeadingApp = true
      trailingHeaderSegments.push(seg)
      pos = markerPos + 1
      continue
    }

    if (markerPos + 2 >= bytes.length) {
      return toErrorResult(new Error('Truncated JPEG segment length.'))
    }

    const segLen = (bytes[markerPos + 1] << 8) | bytes[markerPos + 2]
    const segEnd = markerPos + 1 + segLen
    if (segLen < 2 || segEnd > bytes.length) {
      return toErrorResult(
        new Error(`Invalid JPEG segment length ${segLen} at offset ${pos}.`)
      )
    }

    const payloadStart = markerPos + 3
    const isApp1 = marker === 0xe1
    const isExistingXmp =
      isApp1 && startsWithBytes(bytes, payloadStart, XMP_NAMESPACE_BYTES)
    const isExif =
      isApp1 && startsWithBytes(bytes, payloadStart, EXIF_HEADER_BYTES)

    if (isExif) hasExif = true

    if (!isExistingXmp) {
      const seg = bytes.subarray(segmentStart, segEnd)
      if (!pastLeadingApp && (marker === 0xe0 || isExif)) {
        leadingSegments.push(seg)
      } else {
        pastLeadingApp = true
        trailingHeaderSegments.push(seg)
      }
    }

    pos = segEnd
  }

  if (sosOffset === -1) {
    return toErrorResult(new Error('Invalid JPEG: missing SOS/EOI marker.'))
  }

  const injectedSegments: Uint8Array[] = []
  if (!hasExif) {
    const exifSegment = buildMinimalExifApp1Segment(metadata.createdAt)
    if (exifSegment) injectedSegments.push(exifSegment)
  }
  injectedSegments.push(buildXmpApp1Segment(xmpPacket))

  const restOfFile = bytes.subarray(sosOffset)
  const parts: Uint8Array[] = [
    bytes.subarray(0, 2), // SOI
    ...leadingSegments,
    ...injectedSegments,
    ...trailingHeaderSegments,
    restOfFile,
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
