/**
 * @jest-environment jsdom
 */
import { TweetMedia } from '#domain/valueObjects/tweetMedia'
import {
  extractDomFallbackFromArticle,
  normalizeTwitterImageUrl,
} from './domFallback'

describe('domFallback', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it.each([
    {
      name: 'query-param format and medium size',
      input:
        'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv?format=png&name=medium',
      expected: 'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv.png',
      expectedOrig:
        'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv?format=png&name=orig',
    },
    {
      name: 'path extension with large size',
      input: 'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv.jpg?name=large',
      expected: 'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv.jpg',
      expectedOrig:
        'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv?format=jpg&name=orig',
    },
    {
      name: 'legacy colon variant suffix',
      input: 'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv.webp:large',
      expected: 'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv.webp',
      expectedOrig:
        'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv?format=webp&name=orig',
    },
    {
      name: 'missing format defaults to jpg',
      input: 'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv?name=small',
      expected: 'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv.jpg',
      expectedOrig:
        'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv?format=jpg&name=orig',
    },
  ])(
    'normalizeTwitterImageUrl normalizes $name and resolves orig variant',
    ({ input, expected, expectedOrig }) => {
      const normalized = normalizeTwitterImageUrl(input)
      expect(normalized).toBe(expected)

      const media = TweetMedia.create({
        index: 0,
        type: 'photo',
        url: normalized!,
      })
      expect(media.getVariantUrl('orig')).toBe(expectedOrig)
    }
  )

  it.each([
    {
      name: 'profile avatar',
      src: 'https://pbs.twimg.com/profile_images/123/avatar_normal.jpg',
    },
    {
      name: 'video thumbnail',
      src: 'https://pbs.twimg.com/ext_tw_video_thumb/123/pu/img/abc.jpg',
    },
    {
      name: 'card image',
      src: 'https://pbs.twimg.com/card_img/123/abc?format=jpg&name=small',
    },
    {
      name: 'emoji svg',
      src: 'https://abs-0.twimg.com/emoji/v2/svg/1f600.svg',
    },
    {
      name: 'invalid url',
      src: 'not-a-url',
    },
  ])('normalizeTwitterImageUrl ignores $name', ({ src }) => {
    expect(normalizeTwitterImageUrl(src)).toBeUndefined()
  })

  it('extracts deduplicated images, alt text, and metadata while excluding embedded/quoted content', () => {
    document.body.innerHTML = `
      <article>
        <div data-testid="User-Name"><a href="/alice"><span>Alice</span></a><span>@alice</span></div>
        <a href="/alice/status/12345"><time datetime="2026-05-01T10:00:00.000Z"></time></a>
        <div data-testid="tweetText">Outer caption #art</div>
        <img src="https://pbs.twimg.com/profile_images/1/ava.jpg" alt="avatar" />
        <img src="https://pbs.twimg.com/media/IMG1?format=jpg&name=medium" alt="First drawing" />
        <img src="https://pbs.twimg.com/media/IMG1?format=jpg&name=large" alt="Duplicate size" />
        <img src="https://pbs.twimg.com/media/IMG2?format=png&name=small" alt="Image" />
        <div data-slot="embedded-tweet-frame">
          <div data-testid="tweetText">Quoted caption</div>
          <img src="https://pbs.twimg.com/media/QUOTED1?format=jpg&name=medium" alt="Quoted" />
        </div>
        <article>
          <img src="https://pbs.twimg.com/media/NESTED1?format=jpg&name=medium" alt="Nested" />
        </article>
      </article>
    `

    const article = document.querySelector('article')!
    const snapshot = extractDomFallbackFromArticle(article)

    expect(snapshot).toEqual({
      images: [
        {
          url: 'https://pbs.twimg.com/media/IMG1.jpg',
          altText: 'First drawing',
        },
        {
          url: 'https://pbs.twimg.com/media/IMG2.png',
        },
      ],
      displayName: 'Alice',
      content: 'Outer caption #art',
      createdAt: Date.parse('2026-05-01T10:00:00.000Z'),
      hasVideo: false,
    })
  })

  it.each([
    {
      name: 'pure video tweet',
      html: `
        <article>
          <div data-testid="videoPlayer"><video src="blob:https://x.com/1"></video></div>
        </article>
      `,
    },
    {
      name: 'mixed photo + video tweet',
      html: `
        <article>
          <img src="https://pbs.twimg.com/media/IMG1?format=jpg&name=medium" />
          <div data-testid="videoComponent"></div>
        </article>
      `,
    },
    {
      name: 'text-only tweet without images',
      html: `
        <article>
          <div data-testid="tweetText">Just text</div>
        </article>
      `,
    },
  ])('returns undefined for $name', ({ html }) => {
    document.body.innerHTML = html
    const article = document.querySelector('article')!
    expect(extractDomFallbackFromArticle(article)).toBeUndefined()
  })

  it('does not treat a video inside a quoted tweet as making the outer photo tweet a video', () => {
    document.body.innerHTML = `
      <article>
        <img src="https://pbs.twimg.com/media/OUTER_PHOTO?format=jpg&name=large" alt="Outer photo" />
        <div data-slot="embedded-tweet-frame">
          <div data-testid="videoPlayer"><video></video></div>
        </div>
      </article>
    `

    const article = document.querySelector('article')!
    const snapshot = extractDomFallbackFromArticle(article)

    expect(snapshot?.images).toEqual([
      {
        url: 'https://pbs.twimg.com/media/OUTER_PHOTO.jpg',
        altText: 'Outer photo',
      },
    ])
  })

  it('extracts images from Media Viewer in photo mode', () => {
    document.body.innerHTML = `
      <div data-harvest-observe-id="Media Viewer">
        <img src="https://pbs.twimg.com/media/VIEWER1?format=png&name=large" alt="Viewer photo" />
        <div id="action-bar">
          <a href="/alice/status/999/analytics"></a>
        </div>
        <article>
          <img src="https://pbs.twimg.com/media/SIDEBAR_THREAD?format=jpg&name=small" />
        </article>
      </div>
    `

    const actionBar = document.getElementById('action-bar')!
    const snapshot = extractDomFallbackFromArticle(actionBar)

    expect(snapshot).toEqual({
      images: [
        {
          url: 'https://pbs.twimg.com/media/VIEWER1.png',
          altText: 'Viewer photo',
        },
      ],
      hasVideo: false,
    })
  })
})
