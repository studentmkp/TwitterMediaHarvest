import { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { isSuccessResult } from '#utils/result'
import { injectMediaMetadata } from './injectMetadata'

const sampleMetadata = MediaMetadata.create({
  creator: '@user',
  sourceUrl: 'https://x.com/user/status/1',
  description: 'desc',
  hashtags: [],
  createdAt: new Date('2026-01-01T00:00:00Z'),
})

describe('injectMediaMetadata dispatcher', () => {
  it.each([
    {
      format: 'webp' as const,
      bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46]),
    },
    {
      format: 'gif' as const,
      bytes: new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]),
    },
  ])('passes through $format bytes unchanged', ({ format, bytes }) => {
    const result = injectMediaMetadata(bytes, format, sampleMetadata)

    expect(isSuccessResult(result)).toBe(true)
    if (isSuccessResult(result)) {
      expect(result.value).toBe(bytes)
    }
  })
})
