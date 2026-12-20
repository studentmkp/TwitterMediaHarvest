/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { DownloadScheduler } from './downloadScheduler'

const flushMicrotasks = async () => {
  await Promise.resolve()
  await Promise.resolve()
}

describe('DownloadScheduler', () => {
  it.each([
    {
      name: 'enforces per-host limit of 2 on same host',
      urls: [
        'https://pbs.twimg.com/1.jpg',
        'https://pbs.twimg.com/2.jpg',
        'https://pbs.twimg.com/3.jpg',
        'https://pbs.twimg.com/4.jpg',
      ],
      expectedActive: 2,
      expectedQueued: 2,
    },
    {
      name: 'allows parallel execution across distinct hosts up to global limit 6',
      urls: [
        'https://host1.example/1.jpg',
        'https://host1.example/2.jpg',
        'https://host2.example/1.jpg',
        'https://host2.example/2.jpg',
        'https://host3.example/1.jpg',
        'https://host3.example/2.jpg',
        'https://host4.example/1.jpg',
      ],
      expectedActive: 6,
      expectedQueued: 1,
    },
  ])('$name', async ({ urls, expectedActive, expectedQueued }) => {
    const scheduler = new DownloadScheduler()
    const started: string[] = []

    urls.forEach((url, idx) => {
      scheduler.enqueue({
        jobId: 'job-1',
        assetKey: `image:${idx + 1}`,
        url,
        execute: async () => {
          started.push(`image:${idx + 1}`)
          return { dispatched: true, downloadId: idx + 100 }
        },
      })
    })

    await flushMicrotasks()

    expect(started).toHaveLength(expectedActive)
    expect(scheduler.getStats().activeGlobal).toBe(expectedActive)
    expect(scheduler.getStats().queuedCount).toBe(expectedQueued)
  })

  it('deduplicates enqueue requests for the same (jobId, assetKey)', async () => {
    const scheduler = new DownloadScheduler()
    const execute = jest.fn(async () => ({ dispatched: true, downloadId: 1 }))

    const first = scheduler.enqueue({
      jobId: 'job-1',
      assetKey: 'image:1',
      url: 'https://pbs.twimg.com/1.jpg',
      execute,
    })
    const second = scheduler.enqueue({
      jobId: 'job-1',
      assetKey: 'image:1',
      url: 'https://pbs.twimg.com/1.jpg',
      execute,
    })

    await flushMicrotasks()

    expect(first).toBe(true)
    expect(second).toBe(false)
    expect(execute).toHaveBeenCalledTimes(1)
  })

  it('releases slot on download completion and drains queue in FIFO order', async () => {
    const scheduler = new DownloadScheduler({ maxConcurrentPerHost: 2 })
    const order: string[] = []

    for (let i = 1; i <= 4; i++) {
      const assetKey = `image:${i}`
      scheduler.enqueue({
        jobId: 'job-1',
        assetKey,
        url: `https://pbs.twimg.com/${i}.jpg`,
        execute: async () => {
          order.push(assetKey)
          return { dispatched: true, downloadId: i }
        },
      })
    }

    await flushMicrotasks()
    expect(order).toEqual(['image:1', 'image:2'])

    scheduler.releaseByDownloadId(1)
    await flushMicrotasks()
    expect(order).toEqual(['image:1', 'image:2', 'image:3'])

    scheduler.releaseByDownloadId(2)
    await flushMicrotasks()
    expect(order).toEqual(['image:1', 'image:2', 'image:3', 'image:4'])
  })

  it.each([
    {
      name: 'execute returns dispatched: false',
      execute: async () => ({ dispatched: false }),
    },
    {
      name: 'execute throws an error',
      execute: async () => {
        throw new Error('boom')
      },
    },
  ])(
    'immediately frees slot when $name and starts next queued task',
    async ({ execute }) => {
      const scheduler = new DownloadScheduler({ maxConcurrentPerHost: 1 })
      const secondStarted = jest.fn(async () => ({
        dispatched: true,
        downloadId: 2,
      }))

      scheduler.enqueue({
        jobId: 'job-1',
        assetKey: 'image:1',
        url: 'https://pbs.twimg.com/1.jpg',
        execute,
      })
      scheduler.enqueue({
        jobId: 'job-1',
        assetKey: 'image:2',
        url: 'https://pbs.twimg.com/2.jpg',
        execute: secondStarted,
      })

      await flushMicrotasks()

      expect(secondStarted).toHaveBeenCalledTimes(1)
      expect(scheduler.getStats().activeGlobal).toBe(1)
      expect(scheduler.getStats().queuedCount).toBe(0)
    }
  )
})
