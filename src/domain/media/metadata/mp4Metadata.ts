/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { buildXmpPacket, formatIsoUtc } from './xmpPacket'

const textEncoder = new TextEncoder()

// ISO-BMFF XMP UUID: BE7ACFCB-97A9-42E8-9C71-999491E3AFAC
const XMP_UUID = new Uint8Array([
  0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91,
  0xe3, 0xaf, 0xac,
])

type BoxHeader = {
  type: string
  start: number
  headerSize: number
  end: number
  size: number
}

const readUint32BE = (bytes: Uint8Array, offset: number): number =>
  ((bytes[offset] << 24) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]) >>>
  0

const writeUint32BE = (
  bytes: Uint8Array,
  offset: number,
  value: number
): void => {
  bytes[offset] = (value >>> 24) & 0xff
  bytes[offset + 1] = (value >>> 16) & 0xff
  bytes[offset + 2] = (value >>> 8) & 0xff
  bytes[offset + 3] = value & 0xff
}

const readUint64BE = (bytes: Uint8Array, offset: number): bigint => {
  const hi = BigInt(readUint32BE(bytes, offset))
  const lo = BigInt(readUint32BE(bytes, offset + 4))
  return (hi << 32n) | lo
}

const writeUint64BE = (
  bytes: Uint8Array,
  offset: number,
  value: bigint
): void => {
  writeUint32BE(bytes, offset, Number((value >> 32n) & 0xffffffffn))
  writeUint32BE(bytes, offset + 4, Number(value & 0xffffffffn))
}

const readFourCC = (bytes: Uint8Array, offset: number): string =>
  String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3]
  )

const fourCCBytes = (fourCC: string): Uint8Array => {
  const out = new Uint8Array(4)
  for (let i = 0; i < 4; i++) {
    out[i] = fourCC.charCodeAt(i) & 0xff
  }
  return out
}

const concatBytes = (...parts: Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, p) => sum + p.byteLength, 0)
  const out = new Uint8Array(total)
  let pos = 0
  for (const part of parts) {
    out.set(part, pos)
    pos += part.byteLength
  }
  return out
}

const makeBox = (fourCC: string, ...payloads: Uint8Array[]): Uint8Array => {
  const payloadSize = payloads.reduce((sum, p) => sum + p.byteLength, 0)
  const totalSize = 8 + payloadSize
  const box = new Uint8Array(totalSize)
  writeUint32BE(box, 0, totalSize)
  box.set(fourCCBytes(fourCC), 4)
  let pos = 8
  for (const payload of payloads) {
    box.set(payload, pos)
    pos += payload.byteLength
  }
  return box
}

const parseBoxes = (
  bytes: Uint8Array,
  start: number,
  end: number
): Result<BoxHeader[], Error> => {
  const boxes: BoxHeader[] = []
  let pos = start

  while (pos < end) {
    if (pos + 8 > end) {
      return toErrorResult(
        new Error(`Truncated MP4 box header at offset ${pos}.`)
      )
    }

    const size32 = readUint32BE(bytes, pos)
    const type = readFourCC(bytes, pos + 4)
    let headerSize = 8
    let boxSize: number

    if (size32 === 0) {
      boxSize = end - pos
    } else if (size32 === 1) {
      if (pos + 16 > end) {
        return toErrorResult(
          new Error(`Truncated MP4 64-bit box header at offset ${pos}.`)
        )
      }
      headerSize = 16
      const size64 = readUint64BE(bytes, pos + 8)
      if (size64 < 16n || size64 > BigInt(end - pos)) {
        return toErrorResult(
          new Error(`Invalid MP4 64-bit box size ${size64} at offset ${pos}.`)
        )
      }
      boxSize = Number(size64)
    } else {
      if (size32 < 8 || pos + size32 > end) {
        return toErrorResult(
          new Error(`Invalid MP4 box size ${size32} for "${type}" at ${pos}.`)
        )
      }
      boxSize = size32
    }

    boxes.push({
      type,
      start: pos,
      headerSize,
      end: pos + boxSize,
      size: boxSize,
    })
    pos += boxSize
  }

  return toSuccessResult(boxes)
}

const isXmpUuidBox = (bytes: Uint8Array, box: BoxHeader): boolean => {
  if (box.type !== 'uuid') return false
  const uuidStart = box.start + box.headerSize
  if (uuidStart + 16 > box.end) return false
  for (let i = 0; i < 16; i++) {
    if (bytes[uuidStart + i] !== XMP_UUID[i]) return false
  }
  return true
}

const makeIlstUtf8Atom = (atomFourCC: string, text: string): Uint8Array => {
  const utf8 = textEncoder.encode(text)
  // data FullBox payload: type=1 (UTF-8), locale=0
  const dataHeader = new Uint8Array(8)
  writeUint32BE(dataHeader, 0, 1) // type = 1 (UTF-8)
  writeUint32BE(dataHeader, 4, 0) // locale = 0
  const dataBox = makeBox('data', dataHeader, utf8)
  return makeBox(atomFourCC, dataBox)
}

const makeMetaHdlrBox = (): Uint8Array => {
  // hdlr FullBox for iTunes metadata: version/flags=0, pre_defined=0, handler_type='mdir', manufacturer='appl', reserved=0, name='\0'
  const payload = new Uint8Array(25)
  payload.set(fourCCBytes('mdir'), 8)
  payload.set(fourCCBytes('appl'), 12)
  return makeBox('hdlr', payload)
}

const makeFreeformIlstAtom = (name: string, text: string): Uint8Array => {
  const meanBox = makeBox(
    'mean',
    new Uint8Array(4),
    textEncoder.encode('com.apple.iTunes')
  )
  const nameBox = makeBox('name', new Uint8Array(4), textEncoder.encode(name))
  const dataHeader = new Uint8Array(8)
  writeUint32BE(dataHeader, 0, 1) // UTF-8
  const dataBox = makeBox('data', dataHeader, textEncoder.encode(text))
  return makeBox('----', meanBox, nameBox, dataBox)
}

const isManagedFreeformBox = (bytes: Uint8Array, box: BoxHeader): boolean => {
  if (box.type !== '----') return false
  const children = parseBoxes(bytes, box.start + box.headerSize, box.end)
  if (children.error) return false
  const nameBox = children.value.find(c => c.type === 'name')
  if (!nameBox) return false
  const nameStart = nameBox.start + nameBox.headerSize + 4
  if (nameStart >= nameBox.end) return false
  const name = new TextDecoder().decode(bytes.subarray(nameStart, nameBox.end))
  return name === 'source'
}

const MANAGED_ILST_KEYS = new Set([
  '\u00a9ART',
  '\u00a9cmt',
  '\u00a9des',
  'desc',
  '\u00a9day',
  'purl',
  'keyw',
])

const buildIlstEntries = (
  metadata: MediaMetadata,
  existingIlstBytes?: Uint8Array
): Uint8Array[] => {
  const preserved: Uint8Array[] = []
  if (existingIlstBytes) {
    const parsed = parseBoxes(existingIlstBytes, 0, existingIlstBytes.length)
    if (!parsed.error) {
      for (const box of parsed.value) {
        if (
          !MANAGED_ILST_KEYS.has(box.type) &&
          !isManagedFreeformBox(existingIlstBytes, box)
        ) {
          preserved.push(existingIlstBytes.subarray(box.start, box.end))
        }
      }
    }
  }

  const added: Uint8Array[] = []
  if (metadata.creator) {
    added.push(makeIlstUtf8Atom('\u00a9ART', metadata.creator))
  }
  if (metadata.description) {
    added.push(makeIlstUtf8Atom('\u00a9cmt', metadata.description))
    added.push(makeIlstUtf8Atom('desc', metadata.description))
  }
  if (!Number.isNaN(metadata.createdAt.getTime())) {
    added.push(makeIlstUtf8Atom('\u00a9day', formatIsoUtc(metadata.createdAt)))
  }
  if (metadata.sourceUrl) {
    added.push(makeIlstUtf8Atom('purl', metadata.sourceUrl))
    added.push(makeFreeformIlstAtom('source', metadata.sourceUrl))
  }
  if (metadata.hashtags.length > 0) {
    added.push(makeIlstUtf8Atom('keyw', metadata.hashtags.join(', ')))
  }

  return [...preserved, ...added]
}

const rebuildMetaBox = (
  metadata: MediaMetadata,
  existingMetaPayload?: Uint8Array
): Uint8Array => {
  // meta is a FullBox: 4 bytes (version + flags) followed by child boxes (hdlr, ilst, ...)
  let hasHdlr = false
  let existingIlstPayload: Uint8Array | undefined
  const otherMetaChildren: Uint8Array[] = []

  if (existingMetaPayload && existingMetaPayload.length >= 4) {
    const parsed = parseBoxes(
      existingMetaPayload,
      4,
      existingMetaPayload.length
    )
    if (!parsed.error) {
      for (const child of parsed.value) {
        if (child.type === 'hdlr') {
          hasHdlr = true
          otherMetaChildren.push(
            existingMetaPayload.subarray(child.start, child.end)
          )
        } else if (child.type === 'ilst') {
          existingIlstPayload = existingMetaPayload.subarray(
            child.start + child.headerSize,
            child.end
          )
        } else {
          otherMetaChildren.push(
            existingMetaPayload.subarray(child.start, child.end)
          )
        }
      }
    }
  }

  const children: Uint8Array[] = []
  if (!hasHdlr) {
    children.push(makeMetaHdlrBox())
  }
  children.push(...otherMetaChildren)
  children.push(
    makeBox('ilst', ...buildIlstEntries(metadata, existingIlstPayload))
  )

  return makeBox('meta', new Uint8Array(4), ...children)
}

const rebuildUdtaBox = (
  metadata: MediaMetadata,
  existingUdtaPayload?: Uint8Array
): Uint8Array => {
  let existingMetaPayload: Uint8Array | undefined
  const otherUdtaChildren: Uint8Array[] = []

  if (existingUdtaPayload) {
    const parsed = parseBoxes(
      existingUdtaPayload,
      0,
      existingUdtaPayload.length
    )
    if (!parsed.error) {
      for (const child of parsed.value) {
        if (child.type === 'meta') {
          existingMetaPayload = existingUdtaPayload.subarray(
            child.start + child.headerSize,
            child.end
          )
        } else {
          otherUdtaChildren.push(
            existingUdtaPayload.subarray(child.start, child.end)
          )
        }
      }
    }
  }

  return makeBox(
    'udta',
    ...otherUdtaChildren,
    rebuildMetaBox(metadata, existingMetaPayload)
  )
}

const CONTAINER_BOXES_IN_MOOV = new Set([
  'trak',
  'mdia',
  'minf',
  'stbl',
  'edts',
])

/**
 * Recursively updates stco (32-bit) and co64 (64-bit) chunk offsets inside moov
 * for any offset pointing at or after `thresholdOffset`.
 */
const adjustChunkOffsetsInPlace = (
  moovPayload: Uint8Array,
  start: number,
  end: number,
  thresholdOffset: number,
  delta: number
): Error | undefined => {
  if (delta === 0) return undefined

  const parsed = parseBoxes(moovPayload, start, end)
  if (parsed.error) return parsed.error

  for (const box of parsed.value) {
    const payloadStart = box.start + box.headerSize
    if (CONTAINER_BOXES_IN_MOOV.has(box.type)) {
      const err = adjustChunkOffsetsInPlace(
        moovPayload,
        payloadStart,
        box.end,
        thresholdOffset,
        delta
      )
      if (err) return err
    } else if (box.type === 'stco') {
      if (payloadStart + 8 > box.end) {
        return new Error('Truncated stco box.')
      }
      const entryCount = readUint32BE(moovPayload, payloadStart + 4)
      if (payloadStart + 8 + entryCount * 4 > box.end) {
        return new Error('stco entry count exceeds box bounds.')
      }
      for (let i = 0; i < entryCount; i++) {
        const entryPos = payloadStart + 8 + i * 4
        const oldOffset = readUint32BE(moovPayload, entryPos)
        if (oldOffset >= thresholdOffset) {
          const nextOffset = oldOffset + delta
          if (nextOffset < 0 || nextOffset > 0xffffffff) {
            return new Error(
              `stco offset overflow (${oldOffset} + ${delta}) exceeds uint32.`
            )
          }
          writeUint32BE(moovPayload, entryPos, nextOffset)
        }
      }
    } else if (box.type === 'co64') {
      if (payloadStart + 8 > box.end) {
        return new Error('Truncated co64 box.')
      }
      const entryCount = readUint32BE(moovPayload, payloadStart + 4)
      if (payloadStart + 8 + entryCount * 8 > box.end) {
        return new Error('co64 entry count exceeds box bounds.')
      }
      const thresholdBig = BigInt(thresholdOffset)
      const deltaBig = BigInt(delta)
      for (let i = 0; i < entryCount; i++) {
        const entryPos = payloadStart + 8 + i * 8
        const oldOffset = readUint64BE(moovPayload, entryPos)
        if (oldOffset >= thresholdBig) {
          const nextOffset = oldOffset + deltaBig
          if (nextOffset < 0n) {
            return new Error(`co64 offset underflow (${oldOffset} + ${delta}).`)
          }
          writeUint64BE(moovPayload, entryPos, nextOffset)
        }
      }
    }
  }

  return undefined
}

/**
 * Checks whether any moof/traf/tfhd box uses explicit base-data-offset (flag 0x000001).
 */
const hasFragmentedAbsoluteOffsets = (
  bytes: Uint8Array,
  topBoxes: BoxHeader[]
): boolean => {
  for (const box of topBoxes) {
    if (box.type !== 'moof') continue
    const moofChildren = parseBoxes(bytes, box.start + box.headerSize, box.end)
    if (moofChildren.error) return true
    for (const child of moofChildren.value) {
      if (child.type !== 'traf') continue
      const trafChildren = parseBoxes(
        bytes,
        child.start + child.headerSize,
        child.end
      )
      if (trafChildren.error) return true
      for (const tc of trafChildren.value) {
        if (tc.type === 'tfhd') {
          const pStart = tc.start + tc.headerSize
          if (pStart + 4 > tc.end) return true
          const flags = readUint32BE(bytes, pStart) & 0x00ffffff
          if ((flags & 0x000001) !== 0) return true
        }
      }
    }
  }
  return false
}

const buildXmpUuidBox = (metadata: MediaMetadata): Uint8Array =>
  makeBox('uuid', XMP_UUID, buildXmpPacket(metadata))

export const injectMp4Metadata = (
  bytes: Uint8Array,
  metadata: MediaMetadata
): Result<Uint8Array, Error> => {
  const parsedTop = parseBoxes(bytes, 0, bytes.length)
  if (parsedTop.error) return toErrorResult(parsedTop.error)

  const topBoxes = parsedTop.value
  const hasFtyp = topBoxes.some(box => box.type === 'ftyp')
  if (!hasFtyp) {
    return toErrorResult(new Error('Invalid MP4: missing ftyp box.'))
  }

  const moovBox = topBoxes.find(box => box.type === 'moov')
  if (!moovBox) {
    return toErrorResult(new Error('Invalid MP4: missing moov box.'))
  }

  const xmpUuidBox = buildXmpUuidBox(metadata)

  // If fragmented MP4 uses absolute base-data-offset in moof/tfhd, avoid shifting moov
  // and safely append/replace only the EOF XMP uuid box.
  if (hasFragmentedAbsoluteOffsets(bytes, topBoxes)) {
    const keptTopBoxes = topBoxes
      .filter(box => !isXmpUuidBox(bytes, box))
      .map(box => bytes.subarray(box.start, box.end))
    return toSuccessResult(concatBytes(...keptTopBoxes, xmpUuidBox))
  }

  // Rebuild moov with updated udta/meta/ilst
  const moovChildrenParsed = parseBoxes(
    bytes,
    moovBox.start + moovBox.headerSize,
    moovBox.end
  )
  if (moovChildrenParsed.error) return toErrorResult(moovChildrenParsed.error)

  let existingUdtaPayload: Uint8Array | undefined
  const otherMoovChildren: Uint8Array[] = []
  for (const child of moovChildrenParsed.value) {
    if (child.type === 'udta') {
      existingUdtaPayload = bytes.subarray(
        child.start + child.headerSize,
        child.end
      )
    } else {
      // Copy mutable slice for stco/co64 adjustment
      otherMoovChildren.push(bytes.slice(child.start, child.end))
    }
  }

  const newUdtaBox = rebuildUdtaBox(metadata, existingUdtaPayload)
  const newMoovPayload = concatBytes(...otherMoovChildren, newUdtaBox)
  const newMoovSize = 8 + newMoovPayload.byteLength
  const moovDelta = newMoovSize - moovBox.size

  // Also account for any removed XMP uuid boxes that appeared BEFORE mdat
  let priorRemovedDelta = 0
  for (const box of topBoxes) {
    if (box.start < moovBox.start && isXmpUuidBox(bytes, box)) {
      priorRemovedDelta -= box.size
    }
  }

  // Adjust stco/co64 offsets pointing after moov (and adjust offsets before moov if prior XMP uuid existed)
  if (moovDelta !== 0 || priorRemovedDelta !== 0) {
    const err = adjustChunkOffsetsInPlace(
      newMoovPayload,
      0,
      newMoovPayload.byteLength,
      moovBox.end,
      moovDelta + priorRemovedDelta
    )
    if (err) return toErrorResult(err)
  }

  const newMoovBox = makeBox('moov', newMoovPayload)

  const outputParts: Uint8Array[] = []
  for (const box of topBoxes) {
    if (box === moovBox) {
      outputParts.push(newMoovBox)
    } else if (!isXmpUuidBox(bytes, box)) {
      outputParts.push(bytes.subarray(box.start, box.end))
    }
  }
  outputParts.push(xmpUuidBox)

  return toSuccessResult(concatBytes(...outputParts))
}
