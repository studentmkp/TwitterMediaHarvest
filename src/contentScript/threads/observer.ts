/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import {
  BUTTON_CLASS,
  checkHarvestButtonStatus,
  makeHarvestButton,
} from './button'
import { POST_CONTAINER, findActionBar, getPostRef, hasMedia } from './post'

const addButton = (container: Element) => {
  if (!hasMedia(container)) return

  const bar = findActionBar(container)
  if (!bar || bar.querySelector(`.${BUTTON_CLASS}`)) return

  const ref = getPostRef(container)
  const sampleSlot = bar.lastElementChild
  if (!ref || !sampleSlot) return

  const button = makeHarvestButton(sampleSlot, ref)
  bar.appendChild(button)
  checkHarvestButtonStatus(button, ref)
}

/**
 * Add a download button to every post with media on the page: a post page,
 * the feed, a profile or search results.
 * Posts already done are skipped, so it is safe to run again.
 */
export const addHarvestButtons = (root: ParentNode = document) => {
  root.querySelectorAll(POST_CONTAINER).forEach(addButton)
}

export const observeThreads = (root: HTMLElement = document.body) => {
  let isScheduled = false
  const schedule = () => {
    if (isScheduled) return
    isScheduled = true
    requestAnimationFrame(() => {
      isScheduled = false
      addHarvestButtons(root)
    })
  }

  const observer = new MutationObserver(schedule)
  observer.observe(root, { childList: true, subtree: true })
  addHarvestButtons(root)
  return observer
}
