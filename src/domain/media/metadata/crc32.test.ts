import { crc32 } from './crc32'

const encoder = new TextEncoder()

describe('crc32', () => {
  it.each([
    {
      name: 'standard check vector "123456789"',
      chunks: [encoder.encode('123456789')],
      expected: 0xcbf43926,
    },
    {
      name: 'multi-chunk "1234" + "56789"',
      chunks: [encoder.encode('1234'), encoder.encode('56789')],
      expected: 0xcbf43926,
    },
    {
      name: 'PNG IEND chunk type',
      chunks: [encoder.encode('IEND')],
      expected: 0xae426082,
    },
    {
      name: 'empty input',
      chunks: [new Uint8Array(0)],
      expected: 0x00000000,
    },
  ])('computes IEEE 802.3 CRC-32 for $name', ({ chunks, expected }) => {
    expect(crc32(...chunks)).toBe(expected)
  })
})
