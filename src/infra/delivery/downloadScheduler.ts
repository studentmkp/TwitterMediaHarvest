/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

export const DEFAULT_MAX_CONCURRENT_PER_HOST = 2
export const DEFAULT_MAX_CONCURRENT_GLOBAL = 6

export type ScheduledDownloadResult = {
  dispatched: boolean
  downloadId?: number
}

export type ScheduledDownloadTask = {
  jobId: string
  assetKey: string
  url: string
  execute: () => Promise<ScheduledDownloadResult>
}

export type DownloadSchedulerOptions = {
  maxConcurrentPerHost?: number
  maxConcurrentGlobal?: number
}

type ActiveSlot = {
  host: string
  downloadId?: number
}

const makeTaskKey = (jobId: string, assetKey: string): string =>
  `${jobId}::${assetKey}`

const extractHost = (url: string): string => {
  try {
    return new URL(url).hostname || 'default'
  } catch {
    return 'default'
  }
}

/**
 * Bounded per-host & global concurrency download scheduler.
 * Prevents request bursts and CDN rate limiting when downloading multi-media
 * posts or triggering downloads rapidly via keyboard shortcuts.
 */
export class DownloadScheduler {
  private readonly maxConcurrentPerHost: number
  private readonly maxConcurrentGlobal: number
  private readonly queue: ScheduledDownloadTask[] = []
  private readonly queuedKeys = new Set<string>()
  private readonly activeByAsset = new Map<string, ActiveSlot>()
  private readonly assetKeyByDownloadId = new Map<number, string>()
  private readonly activePerHost = new Map<string, number>()

  constructor(options: DownloadSchedulerOptions = {}) {
    this.maxConcurrentPerHost =
      options.maxConcurrentPerHost ?? DEFAULT_MAX_CONCURRENT_PER_HOST
    this.maxConcurrentGlobal =
      options.maxConcurrentGlobal ?? DEFAULT_MAX_CONCURRENT_GLOBAL
  }

  enqueue(task: ScheduledDownloadTask): boolean {
    const key = makeTaskKey(task.jobId, task.assetKey)
    if (this.queuedKeys.has(key) || this.activeByAsset.has(key)) {
      return false
    }

    this.queue.push(task)
    this.queuedKeys.add(key)
    this.drain()
    return true
  }

  bindDownloadId(jobId: string, assetKey: string, downloadId: number): void {
    const key = makeTaskKey(jobId, assetKey)
    const slot = this.activeByAsset.get(key)
    if (!slot) return

    if (slot.downloadId !== undefined && slot.downloadId !== downloadId) {
      this.assetKeyByDownloadId.delete(slot.downloadId)
    }
    slot.downloadId = downloadId
    this.assetKeyByDownloadId.set(downloadId, key)
  }

  trackInFlight(
    jobId: string,
    assetKey: string,
    url: string,
    downloadId: number
  ): void {
    const key = makeTaskKey(jobId, assetKey)
    if (this.activeByAsset.has(key)) {
      this.bindDownloadId(jobId, assetKey, downloadId)
      return
    }

    const host = extractHost(url)
    this.activeByAsset.set(key, { host, downloadId })
    this.assetKeyByDownloadId.set(downloadId, key)
    this.activePerHost.set(host, (this.activePerHost.get(host) ?? 0) + 1)
  }

  releaseByDownloadId(downloadId: number): boolean {
    const key = this.assetKeyByDownloadId.get(downloadId)
    if (!key) return false
    return this.releaseKey(key)
  }

  releaseByAsset(jobId: string, assetKey: string): boolean {
    return this.releaseKey(makeTaskKey(jobId, assetKey))
  }

  getStats() {
    const activeByHost: Record<string, number> = {}
    for (const [host, count] of this.activePerHost.entries()) {
      if (count > 0) activeByHost[host] = count
    }
    return {
      activeGlobal: this.activeByAsset.size,
      queuedCount: this.queue.length,
      activeByHost,
    }
  }

  private releaseKey(key: string): boolean {
    const slot = this.activeByAsset.get(key)
    if (!slot) return false

    this.activeByAsset.delete(key)
    if (slot.downloadId !== undefined) {
      this.assetKeyByDownloadId.delete(slot.downloadId)
    }

    const remaining = (this.activePerHost.get(slot.host) ?? 1) - 1
    if (remaining <= 0) {
      this.activePerHost.delete(slot.host)
    } else {
      this.activePerHost.set(slot.host, remaining)
    }

    this.drain()
    return true
  }

  private drain(): void {
    while (
      this.activeByAsset.size < this.maxConcurrentGlobal &&
      this.queue.length > 0
    ) {
      const nextIndex = this.queue.findIndex(task => {
        const host = extractHost(task.url)
        return (this.activePerHost.get(host) ?? 0) < this.maxConcurrentPerHost
      })

      if (nextIndex === -1) break

      const [task] = this.queue.splice(nextIndex, 1)
      const key = makeTaskKey(task.jobId, task.assetKey)
      this.queuedKeys.delete(key)

      const host = extractHost(task.url)
      this.activeByAsset.set(key, { host })
      this.activePerHost.set(host, (this.activePerHost.get(host) ?? 0) + 1)

      void this.runTask(task)
    }
  }

  private async runTask(task: ScheduledDownloadTask): Promise<void> {
    try {
      const result = await task.execute()
      if (!result.dispatched) {
        this.releaseByAsset(task.jobId, task.assetKey)
        return
      }
      if (result.downloadId !== undefined) {
        this.bindDownloadId(task.jobId, task.assetKey, result.downloadId)
      }
    } catch {
      this.releaseByAsset(task.jobId, task.assetKey)
    }
  }
}
