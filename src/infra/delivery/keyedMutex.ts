/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/**
 * Serializes async read-modify-write operations sharing the same key
 * (e.g. concurrent `downloads.onChanged` events for assets in the same DeliveryJob).
 */
export class KeyedMutex {
  private readonly chains = new Map<string, Promise<unknown>>()

  async runExclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.chains.get(key) ?? Promise.resolve()

    let release!: () => void
    const current = new Promise<void>(resolve => {
      release = resolve
    })

    const tail = previous.then(() => current)
    this.chains.set(key, tail)

    await previous
    try {
      return await task()
    } finally {
      release()
      if (this.chains.get(key) === tail) {
        this.chains.delete(key)
      }
    }
  }
}
