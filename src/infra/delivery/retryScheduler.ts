/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import AlarmName from '#enums/AlarmName'
import { alarms } from 'webextension-polyfill'

export type RetrySchedulerOptions = {
  onDue: () => Promise<void> | void
  createAlarm?: (when: number) => Promise<void> | void
  now?: () => number
}

/**
 * MV3-safe retry scheduler combining short-term `setTimeout` (precise 2s/6s/18s
 * wakeups while the Service Worker stays alive) with `chrome.alarms` (guaranteed
 * wakeup even if the Service Worker suspends before the backoff expires).
 */
export class RetryScheduler {
  private readonly onDue: () => Promise<void> | void
  private readonly createAlarm: (when: number) => Promise<void> | void
  private readonly now: () => number
  private timer: ReturnType<typeof setTimeout> | undefined
  private scheduledAt: number | undefined

  constructor(options: RetrySchedulerOptions) {
    this.onDue = options.onDue
    this.createAlarm =
      options.createAlarm ??
      (async when => {
        alarms.create(AlarmName.RetryDelivery, { when })
      })
    this.now = options.now ?? (() => Date.now())
  }

  async schedule(nextRetryAt: number): Promise<void> {
    const currentNow = this.now()
    const delayMs = Math.max(0, nextRetryAt - currentNow)

    if (this.scheduledAt === undefined || nextRetryAt < this.scheduledAt) {
      if (this.timer !== undefined) clearTimeout(this.timer)
      this.scheduledAt = nextRetryAt
      this.timer = setTimeout(() => {
        this.timer = undefined
        this.scheduledAt = undefined
        void this.onDue()
      }, delayMs)
    }

    try {
      await this.createAlarm(Math.max(currentNow + 1_000, nextRetryAt))
    } catch (error) {
      // eslint-disable-next-line no-console
      if (__DEV__) console.warn('Failed to schedule retry alarm', error)
    }
  }

  clear(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    this.scheduledAt = undefined
  }
}
