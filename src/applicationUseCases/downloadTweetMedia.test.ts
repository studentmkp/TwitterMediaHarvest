import TweetApiFailed from '#domain/events/TweetApiFailed'
import TweetParsingFailed from '#domain/events/TweetParsingFailed'
import type { DownloaderBuilderMap } from '#domain/useCases/downloadMediaFile'
import {
  InsufficientQuota,
  NoValidSolutionToken,
  TweetIsNotFound,
  TweetProcessingError,
} from '#domain/useCases/fetchTweetSolution'
import { FilenameSetting } from '#domain/valueObjects/filenameSetting'
import { AggregationToken } from '#domain/valueObjects/filenameSetting'
import { Tweet } from '#domain/valueObjects/tweet'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import { TweetUser } from '#domain/valueObjects/tweetUser'
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import PatternToken from '#enums/patternToken'
import Platform from '#enums/platform'
import { MockTweetResponseCache } from '#mocks/caches/tweetResponseCache'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { MockDownloadHistoryRepository } from '#mocks/repositories/downloadHistory'
import { MockDownloadSettingsRepository } from '#mocks/repositories/downloadSettings'
import { MockFeatureSettingsRepository } from '#mocks/repositories/fetureSettings'
import { MockFilenameSettingRepository } from '#mocks/repositories/filenameSetting'
import { MockDownloadMediaFile } from '#mocks/useCases/downloadMediaFile'
import { MockFetchTweetSolution } from '#mocks/useCases/fetchTweetSolution'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { generateDownloadSettings } from '#utils/test/downloadSettings'
import { generateTweet } from '#utils/test/tweet'
import { DownloadTweetMedia } from './downloadTweetMedia'

describe('DownloadTweetMedia', () => {
  const mockDownloadHistoryRepo = new MockDownloadHistoryRepository()
  const mockFilenameSettingRepo = new MockFilenameSettingRepository()
  const mockDownloadSettingsRepo = new MockDownloadSettingsRepository()
  const mockFeatureSettingsRepo = new MockFeatureSettingsRepository()
  const mockDownloadMediaFile = new MockDownloadMediaFile()
  const mockTweetResponseCache = new MockTweetResponseCache()
  const mockDownloaderBuilder: DownloaderBuilderMap = {
    aria2: () => mockDownloadMediaFile,
    browser: () => mockDownloadMediaFile,
  }
  const mockEventPublisher = new MockEventPublisher()
  const mockNativeFetchTweetSolution = new MockFetchTweetSolution()
  const mockXTransactionIdProvider = async () => toSuccessResult('')

  const downloadTweetMedia = new DownloadTweetMedia({
    downloadHistoryRepo: mockDownloadHistoryRepo,
    filenameSettingRepo: mockFilenameSettingRepo,
    downloadSettingsRepo: mockDownloadSettingsRepo,
    featureSettingsRepo: mockFeatureSettingsRepo,
    downloaderBuilder: mockDownloaderBuilder,
    eventPublisher: mockEventPublisher,
    tweetCacheRepo: mockTweetResponseCache,
    solutionProvider: () => mockNativeFetchTweetSolution,
  })

  const mockTweetUser = new TweetUser({
    userId: 'user123',
    displayName: 'Test User',
    screenName: 'testuser',
    isProtected: false,
  })

  const mockTweet = new Tweet({
    content: '',
    id: '123',
    createdAt: new Date(),
    hashtags: ['test'],
    user: mockTweetUser,
    images: [],
    videos: [],
  })

  const mockTweetInfo = new TweetInfo({
    screenName: 'testuser',
    tweetId: '123',
  })

  const _mockFilenameSetting = new FilenameSetting({
    directory: 'downloads',
    groupBy: AggregationToken.Account,
    fileAggregation: true,
    noSubDirectory: false,
    filenamePattern: [
      PatternToken.Account,
      PatternToken.TweetId,
      PatternToken.Serial,
    ],
  })

  afterEach(() => {
    jest.resetAllMocks()
    jest.restoreAllMocks()
    mockDownloadMediaFile.isOk = true
  })

  describe('process', () => {
    it('should successfully download tweet using browser downloader', async () => {
      jest
        .spyOn(mockNativeFetchTweetSolution, 'process')
        .mockResolvedValueOnce(toSuccessResult(mockTweet))

      const mockhistorySave = jest
        .spyOn(mockDownloadHistoryRepo, 'save')
        .mockResolvedValueOnce()

      const browserDownloaderBuilder = jest.spyOn(
        mockDownloaderBuilder,
        'browser'
      )
      const mockPublishAll = jest.spyOn(mockEventPublisher, 'publishAll')

      // Act
      const result = await downloadTweetMedia.process({
        tweetInfo: mockTweetInfo,
        xTransactionIdProvider: mockXTransactionIdProvider,
      })

      // Assert
      expect(result.isOk).toBe(true)
      expect(mockhistorySave).toHaveBeenCalled()
      expect(mockPublishAll).toHaveBeenCalled()
      expect(browserDownloaderBuilder).toHaveBeenCalledWith(
        expect.objectContaining({ platform: Platform.X })
      )

      browserDownloaderBuilder.mockRestore()
      browserDownloaderBuilder.mockReset()
    })

    it('should successfully download tweet using aria2 downloader', async () => {
      // Arrange
      jest.spyOn(mockDownloadSettingsRepo, 'get').mockResolvedValueOnce({
        ...generateDownloadSettings(),
        enableAria2: true,
        askWhereToSave: true,
      })

      jest.spyOn(mockDownloadHistoryRepo, 'save').mockResolvedValueOnce()

      const mockAria2DownloadBuilder = jest.spyOn(
        mockDownloaderBuilder,
        'aria2'
      )

      jest
        .spyOn(mockNativeFetchTweetSolution, 'process')
        .mockResolvedValueOnce(toSuccessResult(mockTweet))

      // Act
      const result = await downloadTweetMedia.process({
        tweetInfo: mockTweetInfo,
        xTransactionIdProvider: mockXTransactionIdProvider,
      })

      // Assert
      expect(result.isOk).toBe(true)
      expect(result.deliveryStatus).toBe(DeliveryJobStatus.Completed)
      expect(mockAria2DownloadBuilder).toHaveBeenCalled()
    })

    it('should handle tweet not found error', async () => {
      // Arrange
      const mockPublish = jest.spyOn(mockEventPublisher, 'publish')
      jest
        .spyOn(mockNativeFetchTweetSolution, 'process')
        .mockResolvedValueOnce(
          toErrorResult(new TweetIsNotFound('Tweet not found'))
        )

      // Act
      const result = await downloadTweetMedia.process({
        tweetInfo: mockTweetInfo,
        xTransactionIdProvider: mockXTransactionIdProvider,
      })

      // Assert
      expect(result.isOk).toBe(false)
      expect(mockPublish).toHaveBeenCalledWith(expect.any(TweetApiFailed))
    })

    it('should handle invalid token error', async () => {
      // Arrange
      const mockPublish = jest.spyOn(mockEventPublisher, 'publish')
      jest
        .spyOn(mockNativeFetchTweetSolution, 'process')
        .mockResolvedValueOnce(
          toErrorResult(new NoValidSolutionToken('Invalid token'))
        )

      // Act
      const result = await downloadTweetMedia.process({
        tweetInfo: mockTweetInfo,
        xTransactionIdProvider: mockXTransactionIdProvider,
      })

      // Assert
      expect(result.isOk).toBe(false)
      expect(mockPublish).toHaveBeenCalledWith(expect.any(TweetApiFailed))
    })

    it('should handle insufficient quota error', async () => {
      // Arrange
      const mockPublish = jest.spyOn(mockEventPublisher, 'publish')
      jest
        .spyOn(mockNativeFetchTweetSolution, 'process')
        .mockResolvedValueOnce(
          toErrorResult(new InsufficientQuota('Rate limit exceeded'))
        )

      // Act
      const result = await downloadTweetMedia.process({
        tweetInfo: mockTweetInfo,
        xTransactionIdProvider: mockXTransactionIdProvider,
      })

      // Assert
      expect(result.isOk).toBe(false)
      expect(mockPublish).toHaveBeenCalledWith(expect.any(TweetApiFailed))
    })

    it('should handle tweet processing error', async () => {
      // Arrange
      const mockPublish = jest.spyOn(mockEventPublisher, 'publish')
      jest
        .spyOn(mockNativeFetchTweetSolution, 'process')
        .mockResolvedValueOnce(
          toErrorResult(new TweetProcessingError('Failed to parse tweet'))
        )

      // Act
      const result = await downloadTweetMedia.process({
        tweetInfo: mockTweetInfo,
        xTransactionIdProvider: mockXTransactionIdProvider,
      })

      // Assert
      expect(result.isOk).toBe(false)
      expect(mockPublish).toHaveBeenCalledWith(expect.any(TweetParsingFailed))
    })

    it('should handle download history save error gracefully', async () => {
      // Arrange
      jest
        .spyOn(mockNativeFetchTweetSolution, 'process')
        .mockResolvedValueOnce(toSuccessResult(mockTweet))
      jest
        .spyOn(mockDownloadSettingsRepo, 'get')
        .mockResolvedValueOnce(generateDownloadSettings())

      jest
        .spyOn(mockDownloadHistoryRepo, 'save')
        .mockResolvedValueOnce(new Error('Save failed'))

      // Act
      const result = await downloadTweetMedia.process({
        tweetInfo: mockTweetInfo,
        xTransactionIdProvider: mockXTransactionIdProvider,
      })

      // Assert
      expect(result.isOk).toBe(true) // Should still succeed even if history save fails
    })

    it('should use tweet cache from cache repository', async () => {
      jest
        .spyOn(mockDownloadSettingsRepo, 'get')
        .mockResolvedValueOnce(generateDownloadSettings())

      jest.spyOn(mockDownloadMediaFile, 'process').mockResolvedValue()

      const mockCacheGet = jest
        .spyOn(mockTweetResponseCache, 'get')
        .mockResolvedValueOnce(toSuccessResult(generateTweet()))

      const mockSolutionProcess = jest.spyOn(
        mockNativeFetchTweetSolution,
        'process'
      )
      const mockhistorySave = jest
        .spyOn(mockDownloadHistoryRepo, 'save')
        .mockResolvedValueOnce()

      jest.spyOn(mockEventPublisher, 'publishAll')
      const result = await downloadTweetMedia.process({
        tweetInfo: mockTweetInfo,
        xTransactionIdProvider: mockXTransactionIdProvider,
      })

      expect(result.isOk).toBeTrue()
      expect(mockhistorySave).toHaveBeenCalledOnce()
      expect(mockSolutionProcess).not.toHaveBeenCalled()
      expect(mockCacheGet).toHaveBeenCalledOnce()
    })
    it.each([
      {
        name: 'the downloader reports a failure',
        breakDownloader: () => {
          jest.spyOn(mockDownloadMediaFile, 'process').mockResolvedValue()
          mockDownloadMediaFile.isOk = false
        },
      },
      {
        name: 'the download rejects',
        breakDownloader: () => {
          jest
            .spyOn(mockDownloadMediaFile, 'process')
            .mockRejectedValue(new Error('Receiving end does not exist.'))
        },
      },
    ])(
      'fails without recording history when $name',
      async ({ breakDownloader }) => {
        jest
          .spyOn(mockNativeFetchTweetSolution, 'process')
          .mockResolvedValueOnce(toSuccessResult(generateTweet()))
        const mockhistorySave = jest.spyOn(mockDownloadHistoryRepo, 'save')
        jest.spyOn(console, 'error').mockImplementation(() => undefined)
        breakDownloader()

        const result = await downloadTweetMedia.process({
          tweetInfo: mockTweetInfo,
          xTransactionIdProvider: mockXTransactionIdProvider,
        })

        expect(result.isOk).toBeFalse()
        expect(mockhistorySave).not.toHaveBeenCalled()
      }
    )

    it('does not refetch a cached tweet whose download failed', async () => {
      jest.spyOn(mockDownloadMediaFile, 'process').mockResolvedValue()
      mockDownloadMediaFile.isOk = false
      jest
        .spyOn(mockTweetResponseCache, 'get')
        .mockResolvedValueOnce(toSuccessResult(generateTweet()))
      const mockSolutionProcess = jest.spyOn(
        mockNativeFetchTweetSolution,
        'process'
      )
      const mockhistorySave = jest.spyOn(mockDownloadHistoryRepo, 'save')

      const result = await downloadTweetMedia.process({
        tweetInfo: mockTweetInfo,
        xTransactionIdProvider: mockXTransactionIdProvider,
      })

      expect(result.isOk).toBeFalse()
      expect(mockSolutionProcess).not.toHaveBeenCalled()
      expect(mockhistorySave).not.toHaveBeenCalled()
    })

    it('delegates browser downloads to DeliveryCoordinator without writing history prematurely', async () => {
      const startOrResumeJob = jest.fn(
        async () => DeliveryJobStatus.Downloading
      )
      const shouldBypassCacheForPost = jest.fn(async () => false)
      const coordinatedUseCase = new DownloadTweetMedia({
        downloadHistoryRepo: mockDownloadHistoryRepo,
        filenameSettingRepo: mockFilenameSettingRepo,
        downloadSettingsRepo: mockDownloadSettingsRepo,
        featureSettingsRepo: mockFeatureSettingsRepo,
        downloaderBuilder: mockDownloaderBuilder,
        eventPublisher: mockEventPublisher,
        tweetCacheRepo: mockTweetResponseCache,
        solutionProvider: () => mockNativeFetchTweetSolution,
        deliveryCoordinator: {
          startOrResumeJob,
          shouldBypassCacheForPost,
        } as unknown as import('./deliveryCoordinator').DeliveryCoordinator,
      })

      jest
        .spyOn(mockTweetResponseCache, 'get')
        .mockResolvedValueOnce(toSuccessResult(generateTweet()))
      const mockhistorySave = jest.spyOn(mockDownloadHistoryRepo, 'save')

      const result = await coordinatedUseCase.process({
        tweetInfo: mockTweetInfo,
        xTransactionIdProvider: mockXTransactionIdProvider,
      })

      expect(result).toEqual({
        isOk: true,
        deliveryStatus: DeliveryJobStatus.Downloading,
      })
      expect(startOrResumeJob).toHaveBeenCalledTimes(1)
      expect(mockhistorySave).not.toHaveBeenCalled()
    })

    describe('DOM graceful degradation fallback', () => {
      const validDomFallback = {
        images: [
          {
            url: 'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv.png',
            altText: 'Art',
          },
        ],
        displayName: 'Test User',
        content: 'Hello #fallback',
        createdAt: 1745490300000,
        hasVideo: false,
      }

      it.each([
        {
          name: '429 InsufficientQuota',
          apiError: new InsufficientQuota('Rate limit exceeded'),
        },
        {
          name: '404 TweetIsNotFound',
          apiError: new TweetIsNotFound('Tweet not found'),
        },
        {
          name: '401 NoValidSolutionToken',
          apiError: new NoValidSolutionToken('Unauthorized'),
        },
        {
          name: 'TweetProcessingError',
          apiError: new TweetProcessingError('Parse error'),
        },
      ])(
        'downloads orig image via DOM fallback when API fails with $name without polluting cache or firing error events',
        async ({ apiError }) => {
          jest
            .spyOn(mockNativeFetchTweetSolution, 'process')
            .mockResolvedValueOnce(toErrorResult(apiError))
          const mockDownloadProcess = jest
            .spyOn(mockDownloadMediaFile, 'process')
            .mockResolvedValue()
          const mockPublish = jest.spyOn(mockEventPublisher, 'publish')
          const mockCacheSave = jest.spyOn(mockTweetResponseCache, 'save')
          const mockCacheSaveAll = jest.spyOn(mockTweetResponseCache, 'saveAll')
          const mockHistorySave = jest
            .spyOn(mockDownloadHistoryRepo, 'save')
            .mockResolvedValueOnce()

          const result = await downloadTweetMedia.process({
            tweetInfo: mockTweetInfo,
            domFallback: validDomFallback,
            xTransactionIdProvider: mockXTransactionIdProvider,
          })

          expect(result.isOk).toBeTrue()
          expect(mockDownloadProcess).toHaveBeenCalledTimes(1)
          const target = mockDownloadProcess.mock.calls[0][0].target
          expect(target.mapBy(p => p.url)).toBe(
            'https://pbs.twimg.com/media/GpSxzlHbYAUBbsv?format=png&name=orig'
          )
          expect(mockPublish).not.toHaveBeenCalled()
          expect(mockCacheSave).not.toHaveBeenCalled()
          expect(mockCacheSaveAll).not.toHaveBeenCalled()
          expect(mockHistorySave).toHaveBeenCalledTimes(1)
        }
      )

      it.each([
        {
          name: 'domFallback is absent',
          domFallback: undefined,
        },
        {
          name: 'domFallback indicates hasVideo',
          domFallback: { ...validDomFallback, hasVideo: true },
        },
        {
          name: 'domFallback has empty images',
          domFallback: { ...validDomFallback, images: [] },
        },
      ])(
        'still fails and publishes TweetApiFailed when $name',
        async ({ domFallback }) => {
          const mockPublish = jest.spyOn(mockEventPublisher, 'publish')
          jest
            .spyOn(mockNativeFetchTweetSolution, 'process')
            .mockResolvedValueOnce(
              toErrorResult(new InsufficientQuota('Rate limit exceeded'))
            )

          const result = await downloadTweetMedia.process({
            tweetInfo: mockTweetInfo,
            domFallback,
            xTransactionIdProvider: mockXTransactionIdProvider,
          })

          expect(result.isOk).toBeFalse()
          expect(mockPublish).toHaveBeenCalledWith(expect.any(TweetApiFailed))
        }
      )

      it('does not trigger DOM fallback when API succeeds', async () => {
        jest
          .spyOn(mockNativeFetchTweetSolution, 'process')
          .mockResolvedValueOnce(toSuccessResult(mockTweet))
        const mockDownloadProcess = jest
          .spyOn(mockDownloadMediaFile, 'process')
          .mockResolvedValue()
        jest.spyOn(mockDownloadHistoryRepo, 'save').mockResolvedValueOnce()

        const result = await downloadTweetMedia.process({
          tweetInfo: mockTweetInfo,
          domFallback: validDomFallback,
          xTransactionIdProvider: mockXTransactionIdProvider,
        })

        expect(result.isOk).toBeTrue()
        // mockTweet has 0 images, proving the API tweet was used rather than domFallback's 1 image
        expect(mockDownloadProcess).not.toHaveBeenCalled()
      })
    })
  })
})
