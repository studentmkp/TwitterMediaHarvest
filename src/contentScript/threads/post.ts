/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

export type ThreadsPostRef = {
  username: string
  shortcode: string
}

/** Each post (and each quoted post inside it) is one pressable container. */
export const POST_CONTAINER = '[data-pressable-container]'

const postPathPattern = /^\/@(?<username>[\w.]+)\/post\/(?<shortcode>[\w-]+)/

export const parsePostPath = (pathname: string): ThreadsPostRef | undefined => {
  const groups = pathname.match(postPathPattern)?.groups
  return groups?.username && groups.shortcode
    ? { username: groups.username, shortcode: groups.shortcode }
    : undefined
}

export const isPostPage = (pathname: string = location.pathname) =>
  parsePostPath(pathname) !== undefined

/** Elements of the post itself, not of a post quoted in it. */
const ownElements = <T extends Element>(container: Element, selector: string) =>
  [...container.querySelectorAll<T>(selector)].filter(
    element => element.closest(POST_CONTAINER) === container
  )

/** The post permalink is the link around its timestamp. */
export const getPostRef = (container: Element): ThreadsPostRef | undefined => {
  const permalink = ownElements<HTMLAnchorElement>(
    container,
    'a[href*="/post/"]'
  ).find(anchor => anchor.querySelector('time'))
  const href = permalink?.getAttribute('href')
  return href
    ? parsePostPath(new URL(href, location.origin).pathname)
    : undefined
}

/** Avatars are plain images; post images are in a picture. */
export const hasMedia = (container: Element) =>
  ownElements(container, 'video, picture img').length > 0

const MIN_ACTIONS = 4

const isActionSlot = (slot: Element) =>
  slot.querySelector(':scope > [role="button"] svg') !== null

/**
 * The bar of like, reply, repost, share (and save) buttons.
 * Labels are localized, so it is told apart by its shape: a row of slots that
 * each hold an icon button. The reply composer has fewer of them.
 */
export const findActionBar = (container: Element): HTMLElement | undefined =>
  ownElements(container, '[role="button"]')
    .map(button => button.parentElement?.parentElement)
    .find(
      (bar): bar is HTMLElement =>
        bar instanceof HTMLElement &&
        bar.children.length >= MIN_ACTIONS &&
        [...bar.children].every(isActionSlot)
    )
