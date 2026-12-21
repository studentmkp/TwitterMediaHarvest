/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import Platform from '#enums/platform'
import {
  CheckDownloadHistoryMessage,
  DownloadFailedMessage,
  DownloadStatusChangedMessage,
  DownloadTweetMediaMessage,
  sendMessage,
} from '#libs/webExtMessage'
import { isSuccessResult } from '#utils/result'
import {
  getClosedTargetArticle,
  getTweetInfoFromArticleChildElement,
} from './article'
import { extractDomFallbackFromArticle } from './domFallback'
import { $$ } from 'select-dom'

type ButtonElement = HTMLElement

export const enum ButtonStatus {
  Downloading = 'downloading',
  Success = 'success',
  Error = 'error',
  PartialFailed = 'partial-failed',
  Downloaded = 'downloaded',
}

const DEFAULT_BUTTON_LABEL = 'Media Harvest'

const cleanButtonStatus = (button: HTMLElement) => {
  button.classList.remove(
    ButtonStatus.Downloading,
    ButtonStatus.Success,
    ButtonStatus.Error,
    ButtonStatus.PartialFailed,
    ButtonStatus.Downloaded
  )
  button.removeAttribute('title')
  return button
}

const setButtonStatus = (status: ButtonStatus) => (button: ButtonElement) => {
  cleanButtonStatus(button)
  button.classList.add(status)
  return button
}

const setPartialFailedLabel = (
  button: ButtonElement,
  completedCount?: number,
  totalCount?: number
) => {
  if (completedCount !== undefined && totalCount !== undefined) {
    const label = `${DEFAULT_BUTTON_LABEL} (${completedCount}/${totalCount})`
    button.setAttribute('title', label)
    button.setAttribute('aria-label', label)
  }
  return button
}

const isDownloadingButton = (button: ButtonElement) =>
  button.classList.contains(ButtonStatus.Downloading)

const isSuccessButton = (button: ButtonElement) =>
  button.classList.contains(ButtonStatus.Success)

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

const buttonClickHandler = (e: MouseEvent) => {
  e.stopImmediatePropagation()
  const target = e.target
  if (!(target instanceof Element)) return

  const button = target.closest<HTMLElement>('.harvester')
  if (!button) return
  if (isDownloadingButton(button)) return

  setButtonStatus(ButtonStatus.Downloading)(button)
  const { value, error } = getTweetInfoFromArticleChildElement(button)
  if (error) {
    // eslint-disable-next-line no-console
    console.error(error)
    return setButtonStatus(ButtonStatus.Error)(button)
  }
  const article = getClosedTargetArticle(button)
  const domFallback = article
    ? extractDomFallbackFromArticle(article)
    : undefined
  const message = new DownloadTweetMediaMessage({
    ...value.mapBy(props => props),
    ...(domFallback ? { domFallback } : {}),
  })
  sendMessage(message)
    .then(resp => {
      if (resp.status === 'error') {
        setButtonStatus(ButtonStatus.Error)(button)
        return
      }
      const nextStatus = deliveryStatusToClickButtonStatus(
        resp.payload?.deliveryStatus
      )
      setButtonStatus(nextStatus)(button)
    })
    .catch(() => setButtonStatus(ButtonStatus.Error)(button))
}

export const makeButtonListener = <T extends ButtonElement>(button: T): T => {
  button.addEventListener('click', buttonClickHandler)
  return button
}

export const checkButtonStatus = <T extends ButtonElement>(button: T): T => {
  const { value, error } = getTweetInfoFromArticleChildElement(button)
  if (error) return button

  const message = new CheckDownloadHistoryMessage({ tweetId: value.tweetId })
  sendMessage(message).then(resp => {
    if (resp.status === 'error') return button
    if (isDownloadingButton(button)) return button
    if (resp.payload.isExist) {
      // A download that just succeeded keeps showing as such: only a failure
      // may replace it.
      if (isSuccessButton(button)) return button
      return setButtonStatus(ButtonStatus.Downloaded)(button)
    }

    switch (resp.payload.deliveryStatus) {
      case DeliveryJobStatus.Queued:
      case DeliveryJobStatus.Downloading:
        return setButtonStatus(ButtonStatus.Downloading)(button)
      case DeliveryJobStatus.PartialFailed:
        setButtonStatus(ButtonStatus.PartialFailed)(button)
        return setPartialFailedLabel(
          button,
          resp.payload.completedCount,
          resp.payload.totalCount
        )
      case DeliveryJobStatus.Failed:
        return setButtonStatus(ButtonStatus.Error)(button)
      case DeliveryJobStatus.Completed:
        return isSuccessButton(button)
          ? button
          : setButtonStatus(ButtonStatus.Downloaded)(button)
      default:
        return cleanButtonStatus(button)
    }
  })

  return button
}

/**
 * Buttons are looked up when the failure arrives: a button can outlive the
 * tweet it was made for (e.g. in photo mode).
 */
const markButtonsOfTweetAsFailed = (tweetId: string): void => {
  for (const button of $$('.harvester')) {
    const { value: tweetInfo } = getTweetInfoFromArticleChildElement(button)
    if (tweetInfo?.tweetId === tweetId)
      setButtonStatus(ButtonStatus.Error)(button)
  }
}

const applyDeliveryStatusToTweetButtons = (
  tweetId: string,
  status: DeliveryJobStatus,
  completedCount: number,
  totalCount: number
): void => {
  for (const button of $$('.harvester')) {
    const { value: tweetInfo } = getTweetInfoFromArticleChildElement(button)
    if (tweetInfo?.tweetId !== tweetId) continue

    switch (status) {
      case DeliveryJobStatus.Completed:
        setButtonStatus(ButtonStatus.Success)(button)
        break
      case DeliveryJobStatus.PartialFailed:
        setButtonStatus(ButtonStatus.PartialFailed)(button)
        setPartialFailedLabel(button, completedCount, totalCount)
        break
      case DeliveryJobStatus.Failed:
        setButtonStatus(ButtonStatus.Error)(button)
        break
      case DeliveryJobStatus.Queued:
      case DeliveryJobStatus.Downloading:
        setButtonStatus(ButtonStatus.Downloading)(button)
        break
    }
  }
}

/**
 * Show a download the service worker reports as failed on the buttons of its
 * tweet. The download failed after its button had already shown the result of
 * starting it.
 *
 * @returns whether the message was such a report.
 */
export const handleDownloadFailedMessage = (message: unknown): boolean => {
  const result = DownloadFailedMessage.validate(message)
  if (!isSuccessResult(result)) return false

  markButtonsOfTweetAsFailed(result.value.payload.tweetId)
  return true
}

/**
 * Syncs end-to-end delivery status updates broadcast from the service worker
 * onto matching X download buttons.
 *
 * @returns whether the message was a `DownloadStatusChangedMessage`.
 */
export const handleDownloadStatusChangedMessage = (
  message: unknown
): boolean => {
  const result = DownloadStatusChangedMessage.validate(message)
  if (!isSuccessResult(result)) return false
  if (result.value.payload.platform !== Platform.X) return true

  const { postId, status, completedCount, totalCount } = result.value.payload
  applyDeliveryStatusToTweetButtons(postId, status, completedCount, totalCount)
  return true
}
