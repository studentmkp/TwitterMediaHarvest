/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

type CreateBlobUrlMessage = {
  type: 'create-blob-url'
  buffer: ArrayBuffer
  mimeType: string
}

type RevokeBlobUrlMessage = {
  type: 'revoke-blob-url'
  url: string
}

type OffscreenMessage = CreateBlobUrlMessage | RevokeBlobUrlMessage

if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener('message', event => {
    const data = event.data as OffscreenMessage | undefined
    const replyPort = event.ports[0]
    if (!data || !replyPort) return

    if (data.type === 'create-blob-url') {
      try {
        const blob = new Blob([data.buffer], { type: data.mimeType })
        const url = URL.createObjectURL(blob)
        replyPort.postMessage({ ok: true, url })
      } catch (error) {
        replyPort.postMessage({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    } else if (data.type === 'revoke-blob-url') {
      URL.revokeObjectURL(data.url)
      replyPort.postMessage({ ok: true })
    }
  })
}
