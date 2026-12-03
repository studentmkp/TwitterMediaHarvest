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

  it.each([
    { name: 'no response', response: undefined },
    { name: 'an ok response', response: { status: 'ok' } },
  ])('reports a dispatched download on $name', async ({ response }) => {
    jest.spyOn(runtime, 'sendMessage').mockResolvedValueOnce(response)

    const useCase = new Aria2DownloadMediaFile(
      new TweetInfo({ tweetId: '1145141919810', screenName: 'x' }),
      Platform.X
    )
    await useCase.process({
      target: new DownloadTarget({
        filename: 'filename',
        url: 'https://foo.bar',
      }),
    })

    expect(useCase.isOk).toBeTrue()
    expect(useCase.events.map(event => event.name)).toEqual([
      'download:status:dispatched:aria2',
    ])
  })

  it.each([
    {
      name: 'aria2 answers with an error',
      mockSendMessage: () =>
        jest
          .spyOn(runtime, 'sendMessage')
          .mockResolvedValueOnce({ status: 'error', reason: 'nope' }),
    },
    {
      name: 'the aria2 extension is missing or disabled',
      mockSendMessage: () =>
        jest
          .spyOn(runtime, 'sendMessage')
          .mockRejectedValueOnce(
            new Error(
              'Could not establish connection. Receiving end does not exist.'
            )
          ),
    },
  ])('fails when $name', async ({ mockSendMessage }) => {
    mockSendMessage()
    jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const useCase = new Aria2DownloadMediaFile(
      new TweetInfo({ tweetId: '1145141919810', screenName: 'x' }),
      Platform.X
    )
    await expect(
      useCase.process({
        target: new DownloadTarget({
          filename: 'filename',
          url: 'https://foo.bar',
        }),
      })
    ).resolves.toBeUndefined()

    expect(useCase.isOk).toBeFalse()
    expect(useCase.events).toEqual([])
  })
})
