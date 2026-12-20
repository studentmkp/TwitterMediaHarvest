/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { runtime } from 'webextension-polyfill'

export interface IBlobUrlDelivery {
  createBlobUrl(bytes: Uint8Array, mimeType: string): Promise<string>
  trackDownload(downloadId: number, blobUrl: string): void
  revokeForDownload(downloadId: number): Promise<void>
  revokeUrl(blobUrl: string): Promise<void>
}

export type BlobUrlBackend = {
  create(bytes: Uint8Array, mimeType: string): Promise<string>
  revoke(url: string): Promise<void>
}

const OFFSCREEN_DOCUMENT_PATH = 'offscreen.html'
const FALLBACK_REVOKE_TTL_MS = 30 * 60 * 1000 // 30 minutes safety net

const createDirectBackend = (): BlobUrlBackend => ({
  async create(bytes, mimeType) {
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    return URL.createObjectURL(new Blob([copy], { type: mimeType }))
  },
  async revoke(url) {
    URL.revokeObjectURL(url)
  },
})

type OffscreenReply = { ok: true; url?: string } | { ok: false; error?: string }

const createChromiumOffscreenBackend = (): BlobUrlBackend => {
  let creatingDocument: Promise<void> | undefined

  const getOffscreenClient = async (): Promise<WindowClient | undefined> => {
    const swSelf = globalThis as unknown as ServiceWorkerGlobalScope
    if (!swSelf.clients?.matchAll) return undefined

    const offscreenUrl = runtime.getURL(OFFSCREEN_DOCUMENT_PATH)
    const windowClients = await swSelf.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    })
    return windowClients.find(client => client.url === offscreenUrl) as
      | WindowClient
      | undefined
  }

  const ensureOffscreenClient = async (): Promise<WindowClient> => {
    const existing = await getOffscreenClient()
    if (existing) return existing

    if (!creatingDocument) {
      creatingDocument = (async () => {
        try {
          await chrome.offscreen.createDocument({
            url: OFFSCREEN_DOCUMENT_PATH,
            reasons: [chrome.offscreen.Reason.BLOBS],
            justification:
              'Create and revoke object URLs for verified media files with embedded metadata or remuxed HLS streams.',
          })
        } catch (error) {
          // Ignore error if another call already created the single offscreen document
          const msg = error instanceof Error ? error.message : String(error)
          if (!msg.includes('single offscreen document')) {
            throw error
          }
        }
      })().finally(() => {
        creatingDocument = undefined
      })
    }

    await creatingDocument

    const client = await getOffscreenClient()
    if (!client) {
      throw new Error('Failed to acquire Chromium offscreen document client.')
    }
    return client
  }

  const postToOffscreen = async (
    message: Record<string, unknown>,
    transferables: Transferable[] = []
  ): Promise<OffscreenReply> => {
    const client = await ensureOffscreenClient()
    return new Promise<OffscreenReply>((resolve, reject) => {
      const channel = new MessageChannel()
      const timeout = setTimeout(() => {
        reject(new Error('Offscreen document blob operation timed out.'))
      }, 15_000)

      channel.port1.onmessage = event => {
        clearTimeout(timeout)
        resolve(event.data as OffscreenReply)
      }

      client.postMessage(message, [channel.port2, ...transferables])
    })
  }

  return {
    async create(bytes, mimeType) {
      // Copy into a dedicated transferable ArrayBuffer so the caller's view is not detached unexpectedly
      const owned = new ArrayBuffer(bytes.byteLength)
      new Uint8Array(owned).set(bytes)

      const reply = await postToOffscreen(
        { type: 'create-blob-url', buffer: owned, mimeType },
        [owned]
      )
      if (!reply.ok || !reply.url) {
        throw new Error(
          (!reply.ok && reply.error) ||
            'Offscreen document failed to create blob URL.'
        )
      }
      return reply.url
    },
    async revoke(url) {
      const client = await getOffscreenClient()
      if (!client) return
      await postToOffscreen({ type: 'revoke-blob-url', url }).catch(() => {})
    },
  }
}

const createDefaultBackend = (): BlobUrlBackend =>
  typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
    ? createDirectBackend()
    : createChromiumOffscreenBackend()

export class BlobUrlDelivery implements IBlobUrlDelivery {
  private readonly backend: BlobUrlBackend
  private readonly ttlMs: number
  private readonly tracked = new Map<
    number,
    { url: string; timer: ReturnType<typeof setTimeout> }
  >()

  constructor(options: { backend?: BlobUrlBackend; ttlMs?: number } = {}) {
    this.backend = options.backend ?? createDefaultBackend()
    this.ttlMs = options.ttlMs ?? FALLBACK_REVOKE_TTL_MS
  }

  async createBlobUrl(bytes: Uint8Array, mimeType: string): Promise<string> {
    return this.backend.create(bytes, mimeType)
  }

  trackDownload(downloadId: number, blobUrl: string): void {
    const existing = this.tracked.get(downloadId)
    if (existing) clearTimeout(existing.timer)

    const timer = setTimeout(() => {
      this.tracked.delete(downloadId)
      void this.backend.revoke(blobUrl)
    }, this.ttlMs)

    this.tracked.set(downloadId, { url: blobUrl, timer })
  }

  async revokeForDownload(downloadId: number): Promise<void> {
    const entry = this.tracked.get(downloadId)
    if (!entry) return
    clearTimeout(entry.timer)
    this.tracked.delete(downloadId)
    await this.backend.revoke(entry.url)
  }

  async revokeUrl(blobUrl: string): Promise<void> {
    await this.backend.revoke(blobUrl)
  }
}
