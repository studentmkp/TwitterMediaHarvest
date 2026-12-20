import { isErrorResult, isSuccessResult } from '#utils/result'
import {
  EmptyMediaError,
  InvalidMediaSignatureError,
  detectMediaFormat,
  mimeTypeForFormat,
  validateMediaBytes,
} from './magicBytes'

const encoder = new TextEncoder()

const validJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const validPng = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00,
])
const validMp4 = new Uint8Array([
  0x00, 0x00, 0x00, 0x10, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00,
  0x00, 0x00, 0x00,
])
const validWebp = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x20, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
])
const validGif = encoder.encode('GIF89a\x01\x00\x01\x00')

describe('magicBytes', () => {
  it.each([
    { name: 'JPEG', bytes: validJpeg, expected: 'jpeg', mime: 'image/jpeg' },
    { name: 'PNG', bytes: validPng, expected: 'png', mime: 'image/png' },
    { name: 'MP4', bytes: validMp4, expected: 'mp4', mime: 'video/mp4' },
    { name: 'WebP', bytes: validWebp, expected: 'webp', mime: 'image/webp' },
    { name: 'GIF', bytes: validGif, expected: 'gif', mime: 'image/gif' },
  ] as const)(
    'detects $name signature and maps MIME type',
    ({ bytes, expected, mime }) => {
      expect(detectMediaFormat(bytes)).toBe(expected)
      expect(mimeTypeForFormat(expected)).toBe(mime)
    }
  )

  it.each([
    {
      name: 'empty 0-byte payload',
      bytes: new Uint8Array(0),
      expectedKind: undefined,
      errorClass: EmptyMediaError,
    },
    {
      name: 'HTML 200 error page',
      bytes: encoder.encode('<!DOCTYPE html><html><body>Error</body></html>'),
      expectedKind: 'image' as const,
      errorClass: InvalidMediaSignatureError,
    },
    {
      name: 'JSON API error body',
      bytes: encoder.encode('{"errors":[{"code":88,"message":"Rate limit"}]}'),
      expectedKind: 'video' as const,
      errorClass: InvalidMediaSignatureError,
    },
    {
      name: 'truncated 2-byte JPEG SOI',
      bytes: new Uint8Array([0xff, 0xd8]),
      expectedKind: 'image' as const,
      errorClass: InvalidMediaSignatureError,
    },
    {
      name: 'MP4 with declared ftyp box larger than payload',
      bytes: new Uint8Array([
        0x00, 0x00, 0x00, 0xff, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
      ]),
      expectedKind: 'video' as const,
      errorClass: InvalidMediaSignatureError,
    },
    {
      name: 'JPEG bytes when video is expected',
      bytes: validJpeg,
      expectedKind: 'video' as const,
      errorClass: InvalidMediaSignatureError,
    },
    {
      name: 'MP4 bytes when image is expected',
      bytes: validMp4,
      expectedKind: 'image' as const,
      errorClass: InvalidMediaSignatureError,
    },
  ])('rejects $name', ({ bytes, expectedKind, errorClass }) => {
    const result = validateMediaBytes(bytes, expectedKind)

    expect(isErrorResult(result)).toBe(true)
    if (isErrorResult(result)) {
      expect(result.error).toBeInstanceOf(errorClass)
    }
  })

  it.each([
    {
      name: 'JPEG as image',
      bytes: validJpeg,
      kind: 'image' as const,
      expected: 'jpeg',
    },
    {
      name: 'PNG as image',
      bytes: validPng,
      kind: 'image' as const,
      expected: 'png',
    },
    {
      name: 'MP4 as video',
      bytes: validMp4,
      kind: 'video' as const,
      expected: 'mp4',
    },
  ])('accepts $name', ({ bytes, kind, expected }) => {
    const result = validateMediaBytes(bytes, kind)

    expect(isSuccessResult(result)).toBe(true)
    if (isSuccessResult(result)) {
      expect(result.value).toBe(expected)
    }
  })
})
