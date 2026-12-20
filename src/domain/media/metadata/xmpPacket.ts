/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { MediaMetadata } from '#domain/valueObjects/mediaMetadata'

const textEncoder = new TextEncoder()

const stripInvalidXmlChars = (input: string): string => {
  let out = ''
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    const isForbidden =
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0xfffe ||
      code === 0xffff
    if (!isForbidden) out += input[i]
  }
  return out
}

export const escapeXml = (input: string): string =>
  stripInvalidXmlChars(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')

export const formatIsoUtc = (date: Date): string =>
  date.toISOString().replace(/\.\d{3}Z$/, 'Z')

const renderXmpXml = (fields: {
  creator: string
  sourceUrl: string
  description: string
  altText?: string
  hashtags: string[]
  createDate: string
}): string => {
  const parts: string[] = [
    '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:Iptc4xmpCore="http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/">',
  ]

  if (fields.creator) {
    parts.push(
      `<dc:creator><rdf:Seq><rdf:li>${escapeXml(fields.creator)}</rdf:li></rdf:Seq></dc:creator>`
    )
  }

  if (fields.sourceUrl) {
    parts.push(`<dc:source>${escapeXml(fields.sourceUrl)}</dc:source>`)
  }

  if (fields.description) {
    parts.push(
      `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(fields.description)}</rdf:li></rdf:Alt></dc:description>`
    )
  }

  if (fields.altText) {
    parts.push(
      `<Iptc4xmpCore:AltTextAccessibility><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(fields.altText)}</rdf:li></rdf:Alt></Iptc4xmpCore:AltTextAccessibility>`
    )
  }

  if (fields.hashtags.length > 0) {
    const items = fields.hashtags
      .map(tag => `<rdf:li>${escapeXml(tag)}</rdf:li>`)
      .join('')
    parts.push(`<dc:subject><rdf:Bag>${items}</rdf:Bag></dc:subject>`)
  }

  if (fields.createDate) {
    parts.push(
      `<xmp:CreateDate>${escapeXml(fields.createDate)}</xmp:CreateDate>`
    )
  }

  parts.push(
    '</rdf:Description>',
    '</rdf:RDF>',
    '</x:xmpmeta>',
    '<?xpacket end="w"?>'
  )
  return parts.join('')
}

const truncateToMaxUtf8Bytes = (text: string, budgetBytes: number): string => {
  if (budgetBytes <= 0) return ''
  const chars = Array.from(text)
  let lo = 0
  let hi = chars.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1
    const candidate = escapeXml(chars.slice(0, mid).join(''))
    if (textEncoder.encode(candidate).byteLength <= budgetBytes) {
      lo = mid
    } else {
      hi = mid - 1
    }
  }
  return chars.slice(0, lo).join('')
}

export const buildXmpPacket = (
  metadata: MediaMetadata,
  options: { maxBytes?: number } = {}
): Uint8Array => {
  const baseFields = {
    creator: metadata.creator,
    sourceUrl: metadata.sourceUrl,
    description: metadata.description,
    altText: metadata.altText,
    hashtags: metadata.hashtags,
    createDate: Number.isNaN(metadata.createdAt.getTime())
      ? ''
      : formatIsoUtc(metadata.createdAt),
  }

  const fullBytes = textEncoder.encode(renderXmpXml(baseFields))
  if (
    options.maxBytes === undefined ||
    fullBytes.byteLength <= options.maxBytes
  ) {
    return fullBytes
  }

  // Re-render without description to calculate remaining byte budget.
  const withoutDescBytes = textEncoder.encode(
    renderXmpXml({ ...baseFields, description: '' })
  )
  const descWrapperOverhead = textEncoder.encode(
    '<dc:description><rdf:Alt><rdf:li xml:lang="x-default"></rdf:li></rdf:Alt></dc:description>'
  ).byteLength

  const remainingForDesc =
    options.maxBytes - withoutDescBytes.byteLength - descWrapperOverhead
  if (remainingForDesc > 0) {
    const truncatedDesc = truncateToMaxUtf8Bytes(
      baseFields.description,
      remainingForDesc
    )
    const candidate = textEncoder.encode(
      renderXmpXml({ ...baseFields, description: truncatedDesc })
    )
    if (candidate.byteLength <= options.maxBytes) return candidate
  }

  // If altText itself still pushes over maxBytes, drop altText next.
  const minimal = textEncoder.encode(
    renderXmpXml({ ...baseFields, description: '', altText: undefined })
  )
  return minimal
}
