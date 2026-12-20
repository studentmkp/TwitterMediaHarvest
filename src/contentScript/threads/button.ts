/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import downloadButtonSVG from '#assets/icons/twitter-download.svg'
import { DownloadHistoryId } from '#domain/entities/downloadHistory'
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import Platform from '#enums/platform'
import {
  CheckDownloadHistoryMessage,
  DownloadStatusChangedMessage,
  DownloadThreadsMediaMessage,
  sendMessage,
} from '#libs/webExtMessage'
import { isSuccessResult } from '#utils/result'
import { ButtonStatus } from '../utils/button'
import { createElementFromHTML } from '../utils/helper'
import type { ThreadsPostRef } from './post'

export const BUTTON_CLASS = 'mh-threads-harvester'
const DEFAULT_BUTTON_LABEL = 'Media Harvest'

const STATUSES = [
  ButtonStatus.Downloading,
  ButtonStatus.Success,
  ButtonStatus.Error,
  ButtonStatus.PartialFailed,
  ButtonStatus.Downloaded,
]

const setStatus = (button: HTMLElement, status: ButtonStatus) => {
  button.classList.remove(...STATUSES)
  button.classList.add(status)
  if (status !== ButtonStatus.PartialFailed) {
    button.removeAttribute('title')
    const control = button.querySelector<HTMLElement>('[role="button"]')
    control?.setAttribute('aria-label', DEFAULT_BUTTON_LABEL)
  }
}

const setPartialFailedLabel = (
  button: HTMLElement,
  completedCount?: number,
  totalCount?: number
) => {
  if (completedCount !== undefined && totalCount !== undefined) {
    const label = `${DEFAULT_BUTTON_LABEL} (${completedCount}/${totalCount})`
    button.setAttribute('title', label)
    const control = button.querySelector<HTMLElement>('[role="button"]')
    control?.setAttribute('aria-label', label)
  }
}

/** Identity and state of the sample button (e.g. id, labels, test ids). */
const isStateAttribute = (name: string) =>
  name === 'id' || name.startsWith('aria-') || name.startsWith('data-')

const shallowClone = <T extends Element>(element: T): T => {
  const clone = element.cloneNode(false) as T
  for (const { name } of [...clone.attributes])
    if (isStateAttribute(name)) clone.removeAttribute(name)
  return clone
}

const ICON_ATTRIBUTES = ['class', 'style', 'width', 'height', 'fill']

const makeIcon = (sampleIcon: SVGElement | null) => {
  const icon = createElementFromHTML(downloadButtonSVG)
  for (const name of ICON_ATTRIBUTES) {
    const value = sampleIcon?.getAttribute(name)
    if (value) icon.setAttribute(name, value)
  }
  return icon
}

/**
 * Copy the layout of a sample action slot, from the slot down to its icon,
 * without its content, handlers or state.
 */
const copySlotLayout = (sampleSlot: Element) => {
  const sampleIcon = sampleSlot.querySelector('svg')
  const path: Element[] = []
  for (
    let node = sampleIcon?.parentElement;
    node && node !== sampleSlot;
    node = node.parentElement
  )
    path.unshift(node)

  const slot = shallowClone(sampleSlot) as HTMLElement
  const iconParent = path.reduce<Element>(
    (parent, node) => parent.appendChild(shallowClone(node)),
    slot
  )
  iconParent.appendChild(makeIcon(sampleIcon))
  return slot
}

const deliveryStatusToClickButtonStatus = (
  deliveryStatus?: DeliveryJobStatus
): ButtonStatus => {
  switch (deliveryStatus) {
    case DeliveryJobStatus.Queued:
    case DeliveryJobStatus.Downloading:
      return ButtonStatus.Downloading
    case DeliveryJobStatus.PartialFailed:
      return ButtonStatus.PartialFailed
    case DeliveryJobStatus.Failed:
      return ButtonStatus.Error
    case DeliveryJobStatus.Completed:
    default:
      return ButtonStatus.Success
  }
}

const download = (button: HTMLElement, ref: ThreadsPostRef) => {
  if (button.classList.contains(ButtonStatus.Downloading)) return

  setStatus(button, ButtonStatus.Downloading)
  sendMessage(
    new DownloadThreadsMediaMessage({
      postId: ref.shortcode,
      username: ref.username,
    })
  )
    .then(resp => {
      if (resp.status === 'error') {
        setStatus(button, ButtonStatus.Error)
        return
      }
      setStatus(
        button,
        deliveryStatusToClickButtonStatus(resp.payload?.deliveryStatus)
      )
    })
    .catch(() => setStatus(button, ButtonStatus.Error))
}

/**
 * Mark the button when the post is in the download history or has an active/
 * partial delivery job, unless a download has started meanwhile.
 */
export const checkHarvestButtonStatus = (
  button: HTMLElement,
  ref: ThreadsPostRef
) => {
  const historyId = DownloadHistoryId.fromPost(Platform.Threads, ref.shortcode)
  sendMessage(new CheckDownloadHistoryMessage({ tweetId: historyId.value }))
    .then(resp => {
      if (resp.status === 'error') return
      if (button.classList.contains(ButtonStatus.Downloading)) return
      if (resp.payload.isExist) {
        setStatus(button, ButtonStatus.Downloaded)
        return
      }

      switch (resp.payload.deliveryStatus) {
        case DeliveryJobStatus.Queued:
        case DeliveryJobStatus.Downloading:
          setStatus(button, ButtonStatus.Downloading)
          break
        case DeliveryJobStatus.PartialFailed:
          setStatus(button, ButtonStatus.PartialFailed)
          setPartialFailedLabel(
            button,
            resp.payload.completedCount,
            resp.payload.totalCount
          )
          break
        case DeliveryJobStatus.Failed:
          setStatus(button, ButtonStatus.Error)
          break
        case DeliveryJobStatus.Completed:
          setStatus(button, ButtonStatus.Downloaded)
          break
      }
    })
    // The status is only a hint: a lost answer leaves the button as it is.
    .catch(() => undefined)
}

/**
 * Syncs end-to-end delivery status updates broadcast from the service worker
 * onto matching Threads harvest buttons.
 */
export const handleThreadsDownloadStatusChangedMessage = (
  message: unknown
): boolean => {
  const result = DownloadStatusChangedMessage.validate(message)
  if (!isSuccessResult(result)) return false
  if (result.value.payload.platform !== Platform.Threads) return true

  const { postId, status, completedCount, totalCount } = result.value.payload
  const buttons = document.querySelectorAll<HTMLElement>(`.${BUTTON_CLASS}`)
  for (const button of buttons) {
    if (button.dataset.mhPostId !== postId) continue

    switch (status) {
      case DeliveryJobStatus.Completed:
        setStatus(button, ButtonStatus.Success)
        break
      case DeliveryJobStatus.PartialFailed:
        setStatus(button, ButtonStatus.PartialFailed)
        setPartialFailedLabel(button, completedCount, totalCount)
        break
      case DeliveryJobStatus.Failed:
        setStatus(button, ButtonStatus.Error)
        break
      case DeliveryJobStatus.Queued:
      case DeliveryJobStatus.Downloading:
        setStatus(button, ButtonStatus.Downloading)
        break
    }
  }
  return true
}

/** Keep the post from handling presses on the button (e.g. opening it). */
const PRESS_EVENTS = [
  'pointerdown',
  'pointerup',
  'mousedown',
  'mouseup',
  'touchstart',
  'touchend',
] as const

export const makeHarvestButton = (
  sampleSlot: Element,
  ref: ThreadsPostRef
): HTMLElement => {
  const button = copySlotLayout(sampleSlot)
  button.classList.add(BUTTON_CLASS)
  button.dataset.mhPostId = ref.shortcode

  const control = button.querySelector<HTMLElement>('[role="button"]')
  control?.setAttribute('aria-label', DEFAULT_BUTTON_LABEL)
  control?.setAttribute('tabindex', '0')

  for (const type of PRESS_EVENTS)
    button.addEventListener(type, e => e.stopPropagation())

  button.addEventListener('click', e => {
    e.preventDefault()
    e.stopPropagation()
    download(button, ref)
  })
  button.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    e.stopPropagation()
    download(button, ref)
  })

  return button
}
