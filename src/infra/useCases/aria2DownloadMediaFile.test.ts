import { DownloadTarget } from '#domain/valueObjects/downloadTarget'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import Platform from '#enums/platform'
import { Aria2DownloadMediaFile } from './aria2DownloadMediaFile'
import { runtime } from 'webextension-polyfill'

describe('unit test for aria2 donwload media file use case', () => {
  afterEach(() => {
    jest.resetAllMocks()
    jest.restoreAllMocks()
  })

  it.each([
    {
      name: 'X',
      platform: Platform.X,
      targetTweet: new TweetInfo({ tweetId: '1145141919810', screenName: 'x' }),
      referrer: 'https://x.com/i/web/status/1145141919810',
    },
    {
      name: 'Threads',
      platform: Platform.Threads,
      targetTweet: new TweetInfo({
        tweetId: 'DfaNgswkQPG',
        screenName: 'zuck',
      }),
      referrer: 'https://www.threads.com/@zuck/post/DfaNgswkQPG',
    },
  ])(
    'dispatches a $name download to aria2 with the post as referrer',
    async ({ platform, targetTweet, referrer }) => {
      const mockSendMessage = jest
        .spyOn(runtime, 'sendMessage')
        .mockImplementationOnce(jest.fn())

      const useCase = new Aria2DownloadMediaFile(targetTweet, platform)
      await useCase.process({
        target: new DownloadTarget({
          filename: 'filename',
          url: 'https://foo.bar',
        }),
      })

      expect(useCase.isOk).toBeTrue()
      expect(mockSendMessage).toHaveBeenCalledOnce()
      expect(mockSendMessage.mock.calls[0][1]).toEqual({
        filename: 'filename',
        url: 'https://foo.bar',
        referrer,
      })
    }
  )
})
