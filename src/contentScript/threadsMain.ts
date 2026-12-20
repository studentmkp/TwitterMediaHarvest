/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { CaptureThreadsResponseMessage, sendMessage } from '#libs/webExtMessage'
import { handleThreadsDownloadStatusChangedMessage } from './threads/button'
import { ThreadsEvent } from './threads/event'
import { observeThreads } from './threads/observer'
import './threads/threads.sass'
import { runtime } from 'webextension-polyfill'

document.addEventListener(ThreadsEvent.Response, e => {
  sendMessage(new CaptureThreadsResponseMessage({ body: e.detail.body }))
})

runtime.onMessage.addListener((message: unknown) => {
  handleThreadsDownloadStatusChangedMessage(message)
})

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => observeThreads(), {
    once: true,
  })
} else {
  observeThreads()
}
