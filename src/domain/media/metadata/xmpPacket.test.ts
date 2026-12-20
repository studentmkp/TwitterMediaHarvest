import { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { buildXmpPacket, escapeXml } from './xmpPacket'

const decoder = new TextDecoder()

describe('xmpPacket', () => {
  it.each([
    {
      name: 'escapes XML special entities',
      input: `Tom & Jerry <"quoted"> 'single'`,
      expected: 'Tom &amp; Jerry &lt;&quot;quoted&quot;&gt; &apos;single&apos;',
    },
    {
      name: 'strips forbidden XML 1.0 control characters while keeping newline and tab',
      input: 'line1\x00\x07\x0b\x1f\n\tline2',
      expected: 'line1\n\tline2',
    },
    {
      name: 'preserves CJK and emoji characters',
      input: '日本語テスト 🎨🦊',
      expected: '日本語テスト 🎨🦊',
    },
  ])('escapeXml: $name', ({ input, expected }) => {
    expect(escapeXml(input)).toBe(expected)
  })

  it('builds a valid XMP packet containing all DC, XMP, and IPTC alt-text fields', () => {
    const metadata = MediaMetadata.create({
      creator: 'Alice (@alice)',
      sourceUrl: 'https://x.com/alice/status/42',
      description: 'Hello & <world>\n\n[Alt Text]\nA cat',
      altText: 'A cat',
      hashtags: ['cats', 'photography'],
      createdAt: new Date('2026-05-01T08:09:10.000Z'),
    })

    const xml = decoder.decode(buildXmpPacket(metadata))

    expect(xml).toContain(
      '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>'
    )
    expect(xml).toContain(
      '<dc:creator><rdf:Seq><rdf:li>Alice (@alice)</rdf:li></rdf:Seq></dc:creator>'
    )
    expect(xml).toContain(
      '<dc:source>https://x.com/alice/status/42</dc:source>'
    )
    expect(xml).toContain('Hello &amp; &lt;world&gt;\n\n[Alt Text]\nA cat')
    expect(xml).toContain(
      '<Iptc4xmpCore:AltTextAccessibility><rdf:Alt><rdf:li xml:lang="x-default">A cat</rdf:li></rdf:Alt></Iptc4xmpCore:AltTextAccessibility>'
    )
    expect(xml).toContain(
      '<dc:subject><rdf:Bag><rdf:li>cats</rdf:li><rdf:li>photography</rdf:li></rdf:Bag></dc:subject>'
    )
    expect(xml).toContain(
      '<xmp:CreateDate>2026-05-01T08:09:10Z</xmp:CreateDate>'
    )
    expect(xml).toContain('<?xpacket end="w"?>')
  })

  it('truncates description safely within maxBytes without splitting UTF-8 code points', () => {
    const metadata = MediaMetadata.create({
      creator: '@alice',
      sourceUrl: 'https://x.com/alice/status/1',
      description: '🦊'.repeat(300),
      hashtags: ['art'],
      createdAt: new Date('2026-01-01T00:00:00Z'),
    })

    const packet = buildXmpPacket(metadata, { maxBytes: 800 })
    const decoded = decoder.decode(packet)

    expect(packet.byteLength).toBeLessThanOrEqual(800)
    expect(decoded).not.toContain('\uFFFD')
    expect(decoded).toContain('<?xpacket end="w"?>')
  })
})
