/**
 * @jest-environment jsdom
 */
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import Platform from '#enums/platform'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { getTweetInfoFromArticleChildElement } from './article'
import {
  checkButtonStatus,
  handleDownloadFailedMessage,
  handleDownloadStatusChangedMessage,
  makeButtonListener,
} from './button'
import { waitFor } from '@testing-library/dom'
import { runtime } from 'webextension-polyfill'

jest.mock('./article')

const mockGetTweetInfo = jest.mocked(getTweetInfoFromArticleChildElement)

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))

const makeButton = (...classes: string[]) => {
  const button = document.createElement('div')
  button.classList.add('harvester', ...classes)
  document.body.appendChild(button)
  return button
}

/** Says which tweet each button belongs to. */
const assignTweets = (tweetIdOf: Map<HTMLElement, string>) =>
  mockGetTweetInfo.mockImplementation(element => {
    const tweetId = tweetIdOf.get(element)
    return tweetId
      ? toSuccessResult(new TweetInfo({ screenName: 'name', tweetId }))
      : toErrorResult(new Error('Failed to get tweet info.'))
  })

const downloadFailedMessage = (tweetId: string) => ({
  action: 'download-failed',
  payload: { tweetId, reason: 'NETWORK_FAILED' },
})

const STATUS_CLASSES = [
  'downloading',
  'success',
  'error',
  'partial-failed',
  'downloaded',
]

const statusOf = (button: HTMLElement) =>
  STATUS_CLASSES.filter(status => button.classList.contains(status))

describe('X harvest button', () => {
  beforeEach(() => jest.clearAllMocks())
  afterEach(() => {
    jest.restoreAllMocks()
    mockGetTweetInfo.mockReset()
    document.body.innerHTML = ''
  })

  describe('checkButtonStatus', () => {
    it.each([
      {
        name: 'marks a clean button',
        status: [],
        isExist: true,
        expected: ['downloaded'],
      },
      {
        name: 'keeps a button showing success',
        status: ['success'],
        isExist: true,
        expected: ['success'],
      },
      {
        name: 'keeps a downloading button',
        status: ['downloading'],
        isExist: true,
        expected: ['downloading'],
      },
      {
        name: 'marks a failed button',
        status: ['error'],
        isExist: true,
        expected: ['downloaded'],
      },
      {
        name: 'keeps a downloaded button',
        status: ['downloaded'],
        isExist: true,
        expected: ['downloaded'],
      },
    ])(
      '$name when the tweet is in the history',
      async ({ status, isExist, expected }) => {
        const button = makeButton(...status)
        assignTweets(new Map([[button, '1145141919']]))
        const sendMessage = jest
          .spyOn(runtime, 'sendMessage')
          .mockResolvedValue({ status: 'ok', payload: { isExist } })

        checkButtonStatus(button)
        await flushPromises()

        expect(sendMessage).toHaveBeenCalledWith({
          action: 'check-download-history',
          payload: { tweetId: '1145141919' },
        })
        expect(statusOf(button)).toEqual(expected)
      }
    )

    it.each([
      // The button of the photo mode is reused for the next tweet.
      {
        name: 'cleans a button showing success',
        status: ['success'],
        expected: [],
      },
      {
        name: 'cleans a downloaded button',
        status: ['downloaded'],
        expected: [],
      },
      { name: 'cleans a failed button', status: ['error'], expected: [] },
      {
        name: 'keeps a downloading button',
        status: ['downloading'],
        expected: ['downloading'],
      },
    ])(
      '$name when the tweet is not in the history',
      async ({ status, expected }) => {
        const button = makeButton(...status)
        assignTweets(new Map([[button, '1145141919']]))
        jest
          .spyOn(runtime, 'sendMessage')
          .mockResolvedValue({ status: 'ok', payload: { isExist: false } })

        checkButtonStatus(button)
        await flushPromises()

        expect(statusOf(button)).toEqual(expected)
      }
    )

    it('keeps the button when the history cannot be checked', async () => {
      const button = makeButton('success')
      assignTweets(new Map([[button, '1145141919']]))
      jest
        .spyOn(runtime, 'sendMessage')
        .mockResolvedValue({ status: 'error', reason: 'nope' })

      checkButtonStatus(button)
      await flushPromises()

      expect(statusOf(button)).toEqual(['success'])
    })

    it('does not check a button whose tweet is unknown', () => {
      const button = makeButton()
      assignTweets(new Map())
      const sendMessage = jest.spyOn(runtime, 'sendMessage')

      checkButtonStatus(button)

      expect(sendMessage).not.toHaveBeenCalled()
    })

    it('keeps showing success after the download of a click succeeds', async () => {
      const button = makeButtonListener(makeButton())
      assignTweets(new Map([[button, '1145141919']]))
      jest
        .spyOn(runtime, 'sendMessage')
        .mockImplementation(async (message: unknown) =>
          (message as { action: string }).action === 'download'
            ? { status: 'ok' }
            : { status: 'ok', payload: { isExist: true } }
        )

      button.click()
      await waitFor(() => expect(statusOf(button)).toEqual(['success']))
      checkButtonStatus(button)
      await flushPromises()

      expect(statusOf(button)).toEqual(['success'])
    })
  })

  describe('handleDownloadFailedMessage', () => {
    it.each([
      { name: 'a button showing success', status: ['success'] },
      { name: 'a downloaded button', status: ['downloaded'] },
      { name: 'a downloading button', status: ['downloading'] },
      { name: 'a clean button', status: [] },
    ])('marks $name of the failed tweet as failed', ({ status }) => {
      const button = makeButton(...status)
      assignTweets(new Map([[button, '1145141919']]))

      const isHandled = handleDownloadFailedMessage(
        downloadFailedMessage('1145141919')
      )

      expect(isHandled).toBe(true)
      expect(statusOf(button)).toEqual(['error'])
    })

    it('marks every button of the failed tweet and no other', () => {
      const inTimeline = makeButton('success')
      const inPhotoMode = makeButton('success')
      const ofOtherTweet = makeButton('success')
      const ofUnknownTweet = makeButton('success')
      assignTweets(
        new Map([
          [inTimeline, '1145141919'],
          [inPhotoMode, '1145141919'],
          [ofOtherTweet, '810'],
        ])
      )

      handleDownloadFailedMessage(downloadFailedMessage('1145141919'))

      expect(statusOf(inTimeline)).toEqual(['error'])
      expect(statusOf(inPhotoMode)).toEqual(['error'])
      expect(statusOf(ofOtherTweet)).toEqual(['success'])
      expect(statusOf(ofUnknownTweet)).toEqual(['success'])
    })

    it.each([
      {
        name: 'a message of another action',
        message: {
          action: 'request-transaction-id',
          payload: { tweetId: '1145141919' },
        },
      },
      {
        name: 'a message without the tweet id',
        message: {
          action: 'download-failed',
          payload: { reason: 'NETWORK_FAILED' },
        },
      },
      { name: 'not a message', message: undefined },
    ])('leaves $name alone', ({ message }) => {
      const button = makeButton('success')
      assignTweets(new Map([[button, '1145141919']]))

      const isHandled = handleDownloadFailedMessage(message)

      expect(isHandled).toBe(false)
      expect(statusOf(button)).toEqual(['success'])
    })
  })

  describe('end-to-end delivery status updates', () => {
    it('keeps button in downloading state when dispatch responds with Downloading', async () => {
      const button = makeButtonListener(makeButton())
      assignTweets(new Map([[button, '1145141919']]))
      jest.spyOn(runtime, 'sendMessage').mockResolvedValue({
        status: 'ok',
        payload: { deliveryStatus: DeliveryJobStatus.Downloading },
      })

      button.click()
      await flushPromises()

      expect(statusOf(button)).toEqual(['downloading'])
    })

    it.each([
      {
        name: 'Completed transitions button to success',
        status: DeliveryJobStatus.Completed,
        completedCount: 4,
        totalCount: 4,
        expected: ['success'],
      },
      {
        name: 'PartialFailed transitions button to partial-failed with progress label',
        status: DeliveryJobStatus.PartialFailed,
        completedCount: 3,
        totalCount: 4,
        expected: ['partial-failed'],
        expectedLabel: 'Media Harvest (3/4)',
      },
      {
        name: 'Failed transitions button to error',
        status: DeliveryJobStatus.Failed,
        completedCount: 0,
        totalCount: 4,
        expected: ['error'],
      },
      {
        name: 'Downloading transitions button to downloading',
        status: DeliveryJobStatus.Downloading,
        completedCount: 1,
        totalCount: 4,
        expected: ['downloading'],
      },
    ])(
      'handleDownloadStatusChangedMessage: $name',
      ({ status, completedCount, totalCount, expected, expectedLabel }) => {
        const button = makeButton('downloading')
        assignTweets(new Map([[button, '1145141919']]))

        const handled = handleDownloadStatusChangedMessage({
          action: 'download-status-changed',
          payload: {
            platform: Platform.X,
            postId: '1145141919',
            status,
            completedCount,
            totalCount,
          },
        })

        expect(handled).toBe(true)
        expect(statusOf(button)).toEqual(expected)
        if (expectedLabel) {
          expect(button.getAttribute('title')).toBe(expectedLabel)
          expect(button.getAttribute('aria-label')).toBe(expectedLabel)
        }
      }
    )

    it('restores partial-failed state and label during checkButtonStatus', async () => {
      const button = makeButton()
      assignTweets(new Map([[button, '1145141919']]))
      jest.spyOn(runtime, 'sendMessage').mockResolvedValue({
        status: 'ok',
        payload: {
          isExist: false,
          deliveryStatus: DeliveryJobStatus.PartialFailed,
          completedCount: 2,
          totalCount: 4,
        },
      })

      checkButtonStatus(button)
      await flushPromises()

      expect(statusOf(button)).toEqual(['partial-failed'])
      expect(button.getAttribute('title')).toBe('Media Harvest (2/4)')
    })
  })
})
