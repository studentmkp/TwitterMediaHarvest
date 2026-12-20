import BrowserDownloadDispatchFailed from '#domain/events/BrowserDownloadDispatchFailed'
import BrowserDownloadDispatched from '#domain/events/BrowserDownloadDispatched'
import { InvalidMediaSignatureError } from '#domain/media/magicBytes'
import { DownloadTarget } from '#domain/valueObjects/downloadTarget'
import { MediaMetadata } from '#domain/valueObjects/mediaMetadata'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import Platform from '#enums/platform'
import type { IBlobUrlDelivery } from '#infra/media/blobUrlDelivery'
import type { IMediaPipeline } from '#infra/media/mediaPipeline'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { BrowserDownloadMediaFile } from './browserDownloadMediaFile'
import { faker } from '@faker-js/faker/locale/en'
import { downloads } from 'webextension-polyfill'

const generateDownloadTarget = () =>
  new DownloadTarget({
    filename: faker.system.fileName(),
    url: faker.internet.url(),
  })

afterEach(() => jest.resetAllMocks())

it('can download target file and emit browser download event', async () => {
  const mockDownload = jest.spyOn(downloads, 'download').mockResolvedValue(1)
  const tweetInfo = new TweetInfo({
    screenName: 'someone',
    tweetId: '1145141919810',
  })
  const useCase = new BrowserDownloadMediaFile(tweetInfo, false, Platform.X)

  const targets = faker.helpers.multiple(generateDownloadTarget, {
    count: faker.number.int({ min: 1, max: 20 }),
  })

  await Promise.all(targets.map(target => useCase.process({ target })))

  expect(mockDownload).toHaveBeenCalledTimes(targets.length)
  expect(useCase.events.length).toBe(targets.length)
  expect(
    useCase.events.every(event => event instanceof BrowserDownloadDispatched)
  ).toBeTruthy()
})

it('can emit internal error event when the browser download api has error', async () => {
  const mockDownload = jest
    .spyOn(downloads, 'download')
    .mockResolvedValue(undefined as unknown as number)
  const tweetInfo = new TweetInfo({
    screenName: 'someone',
    tweetId: '1145141919810',
  })
  const useCase = new BrowserDownloadMediaFile(tweetInfo, false, Platform.X)

  const targets = faker.helpers.multiple(generateDownloadTarget, {
    count: faker.number.int({ min: 1, max: 20 }),
  })

  await Promise.all(targets.map(target => useCase.process({ target })))

  expect(mockDownload).toHaveBeenCalledTimes(targets.length)
  expect(useCase.events.length).toBe(targets.length)
  expect(
    useCase.events.every(
      event => event instanceof BrowserDownloadDispatchFailed
    )
  ).toBeTruthy()
})

it.each([
  { name: 'an X download', platform: Platform.X },
  { name: 'a Threads download', platform: Platform.Threads },
])('tags the dispatched download as $name', async ({ platform }) => {
  jest.spyOn(downloads, 'download').mockResolvedValue(1)
  const useCase = new BrowserDownloadMediaFile(
    new TweetInfo({ screenName: 'zuck', tweetId: 'DfaNgswkQPG' }),
    false,
    platform
  )

  await useCase.process({ target: generateDownloadTarget() })

  expect(useCase.events).toEqual([
    expect.objectContaining({ downloadId: 1, platform }),
  ])
})

describe('BrowserDownloadMediaFile with MediaPipeline and BlobUrlDelivery', () => {
  const tweetInfo = new TweetInfo({
    screenName: 'alice',
    tweetId: '123456',
  })

  const makeMockDelivery = (): jest.Mocked<IBlobUrlDelivery> => ({
    createBlobUrl: jest
      .fn()
      .mockResolvedValue('blob:chrome-extension://ext/abc'),
    trackDownload: jest.fn(),
    revokeForDownload: jest.fn().mockResolvedValue(undefined),
    revokeUrl: jest.fn().mockResolvedValue(undefined),
  })

  it('downloads via processed blob URL while keeping original remote URL in BrowserDownloadDispatched', async () => {
    const mockDownload = jest.spyOn(downloads, 'download').mockResolvedValue(77)
    const mediaPipeline: IMediaPipeline = {
      process: jest.fn().mockResolvedValue(
        toSuccessResult({
          bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
          mimeType: 'image/jpeg',
          metadataInjected: true,
          remuxedFromHls: false,
        })
      ),
    }
    const blobUrlDelivery = makeMockDelivery()
    const useCase = new BrowserDownloadMediaFile(tweetInfo, false, Platform.X, {
      embedMetadata: true,
      mediaPipeline,
      blobUrlDelivery,
    })

    const target = new DownloadTarget({
      url: 'https://pbs.twimg.com/media/photo?format=jpg&name=orig',
      filename: 'alice-123456-1.jpg',
      mediaType: 'image',
      metadata: MediaMetadata.create({
        creator: '@alice',
        sourceUrl: 'https://x.com/alice/status/123456',
        description: 'hi',
        hashtags: [],
        createdAt: new Date('2026-01-01T00:00:00Z'),
      }),
    })

    await useCase.process({ target })

    expect(useCase.isOk).toBe(true)
    expect(mockDownload).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'blob:chrome-extension://ext/abc',
        filename: 'alice-123456-1.jpg',
      })
    )
    expect(blobUrlDelivery.trackDownload).toHaveBeenCalledWith(
      77,
      'blob:chrome-extension://ext/abc'
    )
    expect(useCase.events).toHaveLength(1)
    const dispatched = useCase.events[0] as BrowserDownloadDispatched
    expect(dispatched).toBeInstanceOf(BrowserDownloadDispatched)
    expect(dispatched.downloadConfig.mapBy(p => p.url)).toBe(
      'https://pbs.twimg.com/media/photo?format=jpg&name=orig'
    )
  })

  it('emits BrowserDownloadDispatchFailed without calling downloads.download when pipeline validation fails', async () => {
    const mockDownload = jest.spyOn(downloads, 'download')
    const mediaPipeline: IMediaPipeline = {
      process: jest
        .fn()
        .mockResolvedValue(
          toErrorResult(new InvalidMediaSignatureError('HTML error page'))
        ),
    }
    const blobUrlDelivery = makeMockDelivery()
    const useCase = new BrowserDownloadMediaFile(tweetInfo, false, Platform.X, {
      mediaPipeline,
      blobUrlDelivery,
    })

    await useCase.process({
      target: new DownloadTarget({
        url: 'https://pbs.twimg.com/media/bad.jpg',
        filename: 'bad.jpg',
        mediaType: 'image',
      }),
    })

    expect(useCase.isOk).toBe(false)
    expect(mockDownload).not.toHaveBeenCalled()
    expect(blobUrlDelivery.createBlobUrl).not.toHaveBeenCalled()
    expect(useCase.events[0]).toBeInstanceOf(BrowserDownloadDispatchFailed)
  })

  it('revokes blob URL immediately when browser downloads.download fails', async () => {
    jest
      .spyOn(downloads, 'download')
      .mockResolvedValue(undefined as unknown as number)
    const mediaPipeline: IMediaPipeline = {
      process: jest.fn().mockResolvedValue(
        toSuccessResult({
          bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
          mimeType: 'image/jpeg',
          metadataInjected: false,
          remuxedFromHls: false,
        })
      ),
    }
    const blobUrlDelivery = makeMockDelivery()
    const useCase = new BrowserDownloadMediaFile(tweetInfo, false, Platform.X, {
      mediaPipeline,
      blobUrlDelivery,
    })

    await useCase.process({
      target: new DownloadTarget({
        url: 'https://pbs.twimg.com/media/a.jpg',
        filename: 'a.jpg',
      }),
    })

    expect(useCase.isOk).toBe(false)
    expect(blobUrlDelivery.revokeUrl).toHaveBeenCalledWith(
      'blob:chrome-extension://ext/abc'
    )
    expect(blobUrlDelivery.trackDownload).not.toHaveBeenCalled()
    expect(useCase.events[0]).toBeInstanceOf(BrowserDownloadDispatchFailed)
  })
})
