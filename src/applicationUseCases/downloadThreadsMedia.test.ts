/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { FilenameSetting } from '#domain/valueObjects/filenameSetting'
import { AggregationToken } from '#domain/valueObjects/filenameSetting'
import { ThreadsAuthor } from '#domain/valueObjects/threadsAuthor'
import {
  ThreadsMedia,
  ThreadsMediaType,
} from '#domain/valueObjects/threadsMedia'
import { ThreadsPost } from '#domain/valueObjects/threadsPost'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import PatternToken from '#enums/patternToken'
import Platform from '#enums/platform'
import { MockThreadsPostCache } from '#mocks/caches/threadsPostCache'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { MockDownloadHistoryRepository } from '#mocks/repositories/downloadHistory'
import { MockDownloadSettingsRepository } from '#mocks/repositories/downloadSettings'
import { MockFilenameSettingRepository } from '#mocks/repositories/filenameSetting'
import { MockDownloadMediaFile } from '#mocks/useCases/downloadMediaFile'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { DownloadThreadsMedia } from './downloadThreadsMedia'

const post = ThreadsPost.create({
  id: '4024588638696309702',
  shortcode: 'DfaNgswkQPG',
  createdAt: new Date(1793988374 * 1000),
  content: '',
  author: ThreadsAuthor.create({
    userId: '63055343223',
    username: 'zuck',
    displayName: 'Mark Zuckerberg',
  }),
  medias: [
    ThreadsMedia.create({
      type: ThreadsMediaType.Image,
      index: 0,
      url: 'https://cdn.example/v/885671063_n.webp?stp=dst',
    }),
    ThreadsMedia.create({
      type: ThreadsMediaType.Video,
      index: 1,
      url: 'https://cdn.example/o1/AQNSqs.mp4?efg=abc',
    }),
  ],
})

const command = { postId: 'DfaNgswkQPG', username: 'zuck' }

describe('DownloadThreadsMedia', () => {
  const threadsPostCache = new MockThreadsPostCache()
  const filenameSettingRepo = new MockFilenameSettingRepository()
  const downloadSettingsRepo = new MockDownloadSettingsRepository()
  const eventPublisher = new MockEventPublisher()
  const downloadHistoryRepo = new MockDownloadHistoryRepository()
  let downloader: MockDownloadMediaFile
  let downloaderBuilder: jest.Mock
  let aria2DownloaderBuilder: jest.Mock

  const makeUseCase = () =>
    new DownloadThreadsMedia({
      threadsPostCache,
      downloadHistoryRepo,
      filenameSettingRepo,
      downloadSettingsRepo,
      eventPublisher,
      downloaderBuilder: {
        browser: downloaderBuilder,
        aria2: aria2DownloaderBuilder,
      },
    })

  beforeEach(() => {
    downloader = new MockDownloadMediaFile()
    jest.spyOn(downloader, 'process').mockResolvedValue()
    downloaderBuilder = jest.fn(() => downloader)
    aria2DownloaderBuilder = jest.fn(() => downloader)
    jest.spyOn(downloadHistoryRepo, 'save').mockResolvedValue(undefined)
  })

  afterEach(async () => {
    jest.restoreAllMocks()
    await filenameSettingRepo.reset()
    await downloadSettingsRepo.reset()
  })

  it.each<{ name: string; result: Result<ThreadsPost | undefined> }>([
    { name: 'post is not cached', result: toSuccessResult(undefined) },
    { name: 'cache fails', result: toErrorResult(new Error('broken')) },
    {
      name: 'post has no media',
      result: toSuccessResult(
        ThreadsPost.create({ ...post.mapBy(props => props), medias: [] })
      ),
    },
  ])('fails when $name', async ({ result }) => {
    jest.spyOn(threadsPostCache, 'get').mockResolvedValue(result)
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const publish = jest.spyOn(eventPublisher, 'publish')

    await expect(makeUseCase().process(command)).resolves.toMatchObject({
      isOk: false,
    })
    expect(downloaderBuilder).not.toHaveBeenCalled()
    expect(downloadHistoryRepo.save).not.toHaveBeenCalled()
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'threads:download:failed',
        shortcode: 'DfaNgswkQPG',
        username: 'zuck',
      })
    )
  })

  it.each([
    {
      name: 'download settings cannot be read',
      breakRepo: () =>
        jest
          .spyOn(downloadSettingsRepo, 'get')
          .mockRejectedValue(new Error('storage is gone')),
    },
    {
      name: 'filename setting cannot be read',
      breakRepo: () =>
        jest
          .spyOn(filenameSettingRepo, 'get')
          .mockRejectedValue(new Error('storage is gone')),
    },
  ])('fails when $name', async ({ breakRepo }) => {
    jest.spyOn(threadsPostCache, 'get').mockResolvedValue(toSuccessResult(post))
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
    breakRepo()
    const publish = jest.spyOn(eventPublisher, 'publish')

    await expect(makeUseCase().process(command)).resolves.toMatchObject({
      isOk: false,
    })
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'threads:download:failed',
        shortcode: 'DfaNgswkQPG',
        username: 'zuck',
      })
    )
  })

  it('records the post in the download history', async () => {
    jest.spyOn(threadsPostCache, 'get').mockResolvedValue(toSuccessResult(post))

    await makeUseCase().process(command)

    expect(downloadHistoryRepo.save).toHaveBeenCalledTimes(1)
    const [history] = (downloadHistoryRepo.save as jest.Mock).mock.calls[0]
    expect(history.id.value).toBe('threads:DfaNgswkQPG')
    expect(history.mapBy((_: unknown, props: object) => props)).toMatchObject({
      platform: 'threads',
      mediaType: 'mixed',
    })
  })

  it.each([
    {
      name: 'the downloader reports a failure',
      breakDownloader: (downloader: MockDownloadMediaFile) => {
        downloader.isOk = false
      },
    },
    {
      name: 'the download rejects',
      breakDownloader: (downloader: MockDownloadMediaFile) => {
        jest
          .spyOn(downloader, 'process')
          .mockRejectedValue(new Error('Receiving end does not exist.'))
      },
    },
  ])(
    'fails without recording history when $name',
    async ({ breakDownloader }) => {
      jest
        .spyOn(threadsPostCache, 'get')
        .mockResolvedValue(toSuccessResult(post))
      jest.spyOn(console, 'error').mockImplementation(() => undefined)
      const publish = jest.spyOn(eventPublisher, 'publish')
      breakDownloader(downloader)

      await expect(makeUseCase().process(command)).resolves.toMatchObject({
        isOk: false,
      })
      expect(downloadHistoryRepo.save).not.toHaveBeenCalled()
      expect(publish.mock.calls.map(([event]) => event.name)).toEqual([
        'threads:download:failed',
      ])
    }
  )

  it('still downloads when the history cannot be saved', async () => {
    jest.spyOn(threadsPostCache, 'get').mockResolvedValue(toSuccessResult(post))
    jest
      .spyOn(downloadHistoryRepo, 'save')
      .mockResolvedValue(new Error('db is gone'))
    jest.spyOn(console, 'error').mockImplementation(() => undefined)

    await expect(makeUseCase().process(command)).resolves.toMatchObject({
      isOk: true,
    })
    expect(downloader.process).toHaveBeenCalledTimes(2)
  })

  it('downloads every media with the filename setting', async () => {
    jest.spyOn(threadsPostCache, 'get').mockResolvedValue(toSuccessResult(post))

    await makeUseCase().process(command)

    expect(downloader.process).toHaveBeenCalledTimes(2)
    expect(
      (downloader.process as jest.Mock).mock.calls.map(([{ target }]) =>
        target.mapBy((props: object) => props)
      )
    ).toEqual([
      {
        url: 'https://cdn.example/v/885671063_n.webp?stp=dst',
        filename: 'download/zuck-DfaNgswkQPG-01.webp',
      },
      {
        url: 'https://cdn.example/o1/AQNSqs.mp4?efg=abc',
        filename: 'download/zuck-DfaNgswkQPG-02.mp4',
      },
    ])
  })

  it.each([
    { name: 'platform', token: PatternToken.Platform, expected: 'threads' },
    {
      name: 'accountId',
      token: PatternToken.AccountId,
      expected: '63055343223',
    },
    { name: 'tweetId', token: PatternToken.TweetId, expected: 'DfaNgswkQPG' },
    { name: 'account', token: PatternToken.Account, expected: 'zuck' },
  ])('fills the $name token', async ({ token, expected }) => {
    jest.spyOn(threadsPostCache, 'get').mockResolvedValue(toSuccessResult(post))
    await filenameSettingRepo.save(
      new FilenameSetting({
        directory: 'download',
        fileAggregation: false,
        filenamePattern: [token, PatternToken.Hash],
        groupBy: AggregationToken.Account,
        noSubDirectory: true,
      })
    )

    await makeUseCase().process(command)

    const [{ target }] = (downloader.process as jest.Mock).mock.calls[0]
    expect(target.mapBy((props: { filename: string }) => props.filename)).toBe(
      `${expected}-885671063_n.webp`
    )
  })

  it.each([
    { name: 'asks where to save', askWhereToSave: true },
    { name: 'saves directly', askWhereToSave: false },
  ])('builds the downloader that $name', async ({ askWhereToSave }) => {
    jest.spyOn(threadsPostCache, 'get').mockResolvedValue(toSuccessResult(post))
    await downloadSettingsRepo.save({ askWhereToSave })

    await makeUseCase().process(command)

    expect(downloaderBuilder).toHaveBeenCalledWith({
      targetTweet: new TweetInfo({
        tweetId: 'DfaNgswkQPG',
        screenName: 'zuck',
      }),
      shouldPrompt: askWhereToSave,
      platform: Platform.Threads,
    })
  })

  it.each([
    { name: 'the browser', enableAria2: false, expected: 'browser' },
    { name: 'aria2', enableAria2: true, expected: 'aria2' },
  ])(
    'downloads with $name when enableAria2 is $enableAria2',
    async ({ enableAria2, expected }) => {
      jest
        .spyOn(threadsPostCache, 'get')
        .mockResolvedValue(toSuccessResult(post))
      await downloadSettingsRepo.save({ enableAria2 })

      await makeUseCase().process(command)

      const builders = {
        browser: downloaderBuilder,
        aria2: aria2DownloaderBuilder,
      }
      for (const [name, builder] of Object.entries(builders)) {
        if (name === expected) expect(builder).toHaveBeenCalledOnce()
        else expect(builder).not.toHaveBeenCalled()
      }
    }
  )

  it.each([
    { name: 'succeeds', isOk: true },
    { name: 'fails', isOk: false },
  ])('returns the result when the downloader $name', async ({ isOk }) => {
    jest.spyOn(threadsPostCache, 'get').mockResolvedValue(toSuccessResult(post))
    downloader.isOk = isOk

    await expect(makeUseCase().process(command)).resolves.toMatchObject({
      isOk,
    })
  })

  it('delegates browser downloads to DeliveryCoordinator without writing history prematurely', async () => {
    jest.spyOn(threadsPostCache, 'get').mockResolvedValue(toSuccessResult(post))
    const startOrResumeJob = jest.fn(async () => DeliveryJobStatus.Downloading)
    const useCase = new DownloadThreadsMedia({
      threadsPostCache,
      downloadHistoryRepo,
      filenameSettingRepo,
      downloadSettingsRepo,
      eventPublisher,
      downloaderBuilder: {
        browser: downloaderBuilder,
        aria2: aria2DownloaderBuilder,
      },
      deliveryCoordinator: {
        startOrResumeJob,
      } as unknown as import('./deliveryCoordinator').DeliveryCoordinator,
    })

    const result = await useCase.process(command)

    expect(result).toEqual({
      isOk: true,
      deliveryStatus: DeliveryJobStatus.Downloading,
    })
    expect(startOrResumeJob).toHaveBeenCalledTimes(1)
    expect(downloadHistoryRepo.save).not.toHaveBeenCalled()
  })

  it.each([
    { name: 'fails', isOk: false, expected: ['threads:download:failed'] },
    { name: 'succeeds', isOk: true, expected: [] },
  ])(
    'publishes $expected when the downloader $name',
    async ({ isOk, expected }) => {
      jest
        .spyOn(threadsPostCache, 'get')
        .mockResolvedValue(toSuccessResult(post))
      const publish = jest.spyOn(eventPublisher, 'publish')
      downloader.isOk = isOk

      await makeUseCase().process(command)

      expect(publish.mock.calls.map(([event]) => event.name)).toEqual(expected)
    }
  )

  it('publishes the downloader events', async () => {
    jest.spyOn(threadsPostCache, 'get').mockResolvedValue(toSuccessResult(post))
    const publishAll = jest.spyOn(eventPublisher, 'publishAll')
    const event = { name: 'download:status:dispatched:browser' } as IDomainEvent
    downloader.events = [event]

    await makeUseCase().process(command)

    expect(publishAll).toHaveBeenCalledWith(event)
  })
})
