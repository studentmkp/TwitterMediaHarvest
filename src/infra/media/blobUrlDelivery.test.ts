import { type BlobUrlBackend, BlobUrlDelivery } from './blobUrlDelivery'

describe('BlobUrlDelivery', () => {
  afterEach(() => {
    jest.useRealTimers()
  })

  it('creates, tracks, and revokes blob URLs when download completes', async () => {
    const backend: BlobUrlBackend = {
      create: jest.fn().mockResolvedValue('blob:chrome-extension://id/123'),
      revoke: jest.fn().mockResolvedValue(undefined),
    }
    const delivery = new BlobUrlDelivery({ backend, ttlMs: 60_000 })

    const url = await delivery.createBlobUrl(
      new Uint8Array([1, 2, 3]),
      'image/jpeg'
    )
    expect(url).toBe('blob:chrome-extension://id/123')

    delivery.trackDownload(42, url)
    await delivery.revokeForDownload(42)
    await delivery.revokeForDownload(42) // idempotent

    expect(backend.revoke).toHaveBeenCalledTimes(1)
    expect(backend.revoke).toHaveBeenCalledWith(url)
  })

  it('auto-revokes tracked blob URL after safety TTL if completion event is missed', async () => {
    jest.useFakeTimers()
    const backend: BlobUrlBackend = {
      create: jest.fn().mockResolvedValue('blob:chrome-extension://id/ttl'),
      revoke: jest.fn().mockResolvedValue(undefined),
    }
    const delivery = new BlobUrlDelivery({ backend, ttlMs: 5_000 })

    const url = await delivery.createBlobUrl(new Uint8Array([1]), 'video/mp4')
    delivery.trackDownload(99, url)

    jest.advanceTimersByTime(5_000)

    expect(backend.revoke).toHaveBeenCalledWith(url)
  })
})
