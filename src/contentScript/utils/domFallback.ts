/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type {
  DomFallbackImagePayload,
  DomFallbackTweetPayload,
} from '#libs/webExtMessage/messages/downloadTweetMedia'
import {
  isArticlePhotoMode,
  isOwnByEmbedded,
  isPhotoInQuotedContent,
  isVideoInQuotedContent,
} from './article'

const MEDIA_PATH_PREFIX = '/media/'
const VALID_EXT_PATTERN = /^[a-zA-Z0-9]+$/
const FILE_EXT_PATTERN = /\.([a-zA-Z0-9]+)$/
const COLON_VARIANT_PATTERN = /:[a-zA-Z0-9_-]+$/
const DEFAULT_ALT_PLACEHOLDERS = new Set(['Image', '圖片', '画像', '图像'])
const VIDEO_SELECTORS =
  'video, [data-testid="videoPlayer"], [data-testid="videoComponent"]'
const MEDIA_IMG_SELECTOR = 'img[src*="pbs.twimg.com/media/"]'

/**
 * Normalizes a rendered Twitter/X image URL (`pbs.twimg.com/media/...`) into
 * the canonical `https://pbs.twimg.com/media/<id>.<ext>` form expected by
 * `TweetMedia.getVariantUrl('orig')` and `tweetToTweetMediaFiles`.
 */
export const normalizeTwitterImageUrl = (src: string): string | undefined => {
  if (!src || !URL.canParse(src)) return undefined

  const url = new URL(src)
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'pbs.twimg.com' ||
    !url.pathname.startsWith(MEDIA_PATH_PREFIX)
  ) {
    return undefined
  }

  const rawSegment = url.pathname
    .slice(MEDIA_PATH_PREFIX.length)
    .replace(/\/+$/, '')
    .replace(COLON_VARIANT_PATTERN, '')

  if (!rawSegment || rawSegment.includes('/')) return undefined

  const formatParam = url.searchParams.get('format')
  const pathExtMatch = rawSegment.match(FILE_EXT_PATTERN)
  const ext =
    formatParam && VALID_EXT_PATTERN.test(formatParam)
      ? formatParam.toLowerCase()
      : pathExtMatch
        ? pathExtMatch[1].toLowerCase()
        : 'jpg'

  const baseId = pathExtMatch
    ? rawSegment.slice(0, -pathExtMatch[0].length)
    : rawSegment

  if (!baseId) return undefined

  return `https://pbs.twimg.com/media/${baseId}.${ext}`
}

const isElementOwnedByArticle = (
  el: HTMLElement,
  article: HTMLElement
): boolean => {
  if (article.tagName === 'ARTICLE' && el.closest('article') !== article) {
    return false
  }
  if (isOwnByEmbedded(el)) return false
  if (isPhotoInQuotedContent(el)) return false
  if (isVideoInQuotedContent(el)) return false
  return true
}

const extractAltText = (img: HTMLImageElement): string | undefined => {
  const alt = img.getAttribute('alt')?.trim()
  if (!alt || DEFAULT_ALT_PLACEHOLDERS.has(alt)) return undefined
  return alt
}

const findPhotoModeViewerRoot = (): HTMLElement | null =>
  document.querySelector<HTMLElement>(
    '[data-harvest-observe-id="Media Viewer"]'
  ) ??
  document.querySelector<HTMLElement>('[data-base-ui-portal]') ??
  document.querySelector<HTMLElement>('[aria-labelledby="modal-header"]')

const extractDisplayName = (article: HTMLElement): string | undefined => {
  const userNameContainers = Array.from(
    article.querySelectorAll<HTMLElement>('[data-testid="User-Name"]')
  )
  const owned = userNameContainers.find(el =>
    isElementOwnedByArticle(el, article)
  )
  if (!owned) return undefined

  const firstLink = owned.querySelector<HTMLElement>('a')
  const text = (firstLink ?? owned).textContent?.trim()
  if (!text) return undefined

  const beforeHandle = text.split('@')[0]?.trim()
  return beforeHandle || text
}

const extractContent = (article: HTMLElement): string | undefined => {
  const textNodes = Array.from(
    article.querySelectorAll<HTMLElement>('[data-testid="tweetText"]')
  )
  const owned = textNodes.find(el => isElementOwnedByArticle(el, article))
  const content = owned?.textContent?.trim()
  return content || undefined
}

const extractCreatedAt = (article: HTMLElement): number | undefined => {
  const timeNodes = Array.from(
    article.querySelectorAll<HTMLTimeElement>('time[datetime]')
  )
  const owned = timeNodes.find(el => isElementOwnedByArticle(el, article))
  const raw = owned?.getAttribute('datetime')
  if (!raw) return undefined
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : undefined
}

export const extractDomFallbackFromArticle = (
  article: HTMLElement
): DomFallbackTweetPayload | undefined => {
  const photoMode = isArticlePhotoMode(article)
  let candidateImgs: HTMLImageElement[] = []
  let hasVideo = false

  if (photoMode) {
    const viewerRoot = findPhotoModeViewerRoot()
    if (viewerRoot) {
      hasVideo = Array.from(
        viewerRoot.querySelectorAll<HTMLElement>(VIDEO_SELECTORS)
      ).some(el => !el.closest('article'))

      candidateImgs = Array.from(
        viewerRoot.querySelectorAll<HTMLImageElement>(MEDIA_IMG_SELECTOR)
      ).filter(img => !img.closest('article'))
    }
  } else {
    hasVideo = Array.from(
      article.querySelectorAll<HTMLElement>(VIDEO_SELECTORS)
    ).some(el => isElementOwnedByArticle(el, article))

    candidateImgs = Array.from(
      article.querySelectorAll<HTMLImageElement>(MEDIA_IMG_SELECTOR)
    ).filter(img => isElementOwnedByArticle(img, article))
  }

  if (hasVideo) return undefined

  const seenUrls = new Set<string>()
  const images: DomFallbackImagePayload[] = []

  for (const img of candidateImgs) {
    const src = img.getAttribute('src') ?? img.src
    const normalized = normalizeTwitterImageUrl(src)
    if (!normalized || seenUrls.has(normalized)) continue

    seenUrls.add(normalized)
    const altText = extractAltText(img)
    images.push({
      url: normalized,
      ...(altText ? { altText } : {}),
    })
  }

  if (images.length === 0) return undefined

  const displayName = extractDisplayName(article)
  const content = extractContent(article)
  const createdAt = extractCreatedAt(article)

  return {
    images,
    ...(displayName ? { displayName } : {}),
    ...(content ? { content } : {}),
    ...(createdAt !== undefined ? { createdAt } : {}),
    hasVideo: false,
  }
}
