/**
 * @jest-environment jsdom
 */
import { DeliveryJobStatus } from '#enums/deliveryStatus'
import Platform from '#enums/platform'
import {
  BUTTON_CLASS,
  checkHarvestButtonStatus,
  handleThreadsDownloadStatusChangedMessage,
  makeHarvestButton,
} from './button'
import { POST_CONTAINER, findActionBar } from './post'
import { postHtml } from './test-utils/postHtml'
import { screen, waitFor } from '@testing-library/dom'
import { runtime } from 'webextension-polyfill'

jest.mock(
  '#assets/icons/twitter-download.svg',
  () => '<svg viewBox="0 0 24 24"><path></path><path></path><path></path></svg>'
)

const ref = { username: 'zuck', shortcode: 'DfaNgswkQPG' }

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))

const renderButton = () => {
  document.body.innerHTML = postHtml()
  const bar = findActionBar(document.querySelector(POST_CONTAINER)!)!
  const button = makeHarvestButton(bar.lastElementChild!, ref)
  bar.appendChild(button)
  return button
}

describe('Threads harvest button', () => {
  beforeEach(() => jest.clearAllMocks())
  afterEach(() => {
    jest.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('copies the layout of the sample slot without its state', () => {
    const button = renderButton()

    expect(button).toHaveClass('slot', BUTTON_CLASS)
    const control = screen.getByRole('button', { name: 'Media Harvest' })
    expect(button).toContainElement(control)
    expect(control).not.toHaveAttribute('data-testid')
    expect(control.querySelector('.icon-wrap > svg')).toHaveAttribute(
      'class',
      'icon'
    )
    expect(control.querySelector('svg')).toHaveAttribute('width', '18')
    expect(button.querySelector('title')).toBeNull()
  })

  it('sends the download message on click', async () => {
    const sendMessage = jest
      .spyOn(runtime, 'sendMessage')
      .mockResolvedValue({ status: 'ok' })

    const button = renderButton()
    button.click()

    expect(button).toHaveClass('downloading')
    expect(sendMessage).toHaveBeenCalledWith({
      action: 'download-threads-media',
      payload: { postId: 'DfaNgswkQPG', username: 'zuck' },
    })
    await waitFor(() => expect(button).toHaveClass('success'))
    expect(button).not.toHaveClass('downloading')
  })

  it.each([
    {
      name: 'error response',
      mock: (spy: jest.SpyInstance) =>
        spy.mockResolvedValue({ status: 'error', reason: 'nope' }),
    },
    {
      name: 'rejected message',
      mock: (spy: jest.SpyInstance) => spy.mockRejectedValue(new Error('gone')),
    },
  ])('shows an error on $name', async ({ mock }) => {
    mock(jest.spyOn(runtime, 'sendMessage'))

    const button = renderButton()
    button.click()

    await waitFor(() => expect(button).toHaveClass('error'))
  })

  it.each([
    { name: 'Enter', key: 'Enter', expected: 1 },
    { name: 'Space', key: ' ', expected: 1 },
    { name: 'Tab', key: 'Tab', expected: 0 },
  ])('handles the $name key', ({ key, expected }) => {
    const sendMessage = jest
      .spyOn(runtime, 'sendMessage')
      .mockResolvedValue({ status: 'ok' })

    renderButton().dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true })
    )

    expect(sendMessage).toHaveBeenCalledTimes(expected)
  })

  it('ignores clicks while downloading', () => {
    const sendMessage = jest
      .spyOn(runtime, 'sendMessage')
      .mockReturnValue(new Promise(() => undefined))

    const button = renderButton()
    button.click()
    button.click()

    expect(sendMessage).toHaveBeenCalledTimes(1)
  })

  it.each([
    { name: 'click', event: () => new MouseEvent('click', { bubbles: true }) },
    {
      name: 'pointerdown',
      event: () => new MouseEvent('pointerdown', { bubbles: true }),
    },
  ])('keeps the $name from reaching the post', ({ event }) => {
    jest.spyOn(runtime, 'sendMessage').mockResolvedValue({ status: 'ok' })
    const button = renderButton()
    const onPost = jest.fn()
    document
      .querySelector(POST_CONTAINER)!
      .addEventListener(event().type, onPost)

    button.dispatchEvent(event())

    expect(onPost).not.toHaveBeenCalled()
  })

  describe('download history', () => {
    it('asks whether the post was downloaded with its threads id', () => {
      const sendMessage = jest
        .spyOn(runtime, 'sendMessage')
        .mockResolvedValue({ status: 'ok', payload: { isExist: false } })

      checkHarvestButtonStatus(renderButton(), ref)

      expect(sendMessage).toHaveBeenCalledWith({
        action: 'check-download-history',
        payload: { tweetId: 'threads:DfaNgswkQPG' },
      })
    })

    it.each([
      {
        name: 'downloaded post',
        response: { status: 'ok', payload: { isExist: true } },
        expected: ['downloaded'],
      },
      {
        name: 'new post',
        response: { status: 'ok', payload: { isExist: false } },
        expected: [],
      },
      {
        name: 'failed check',
        response: { status: 'error', reason: 'nope' },
        expected: [],
      },
    ])('marks a $name', async ({ response, expected }) => {
      jest.spyOn(runtime, 'sendMessage').mockResolvedValue(response)
      const button = renderButton()

      checkHarvestButtonStatus(button, ref)

      await flushPromises()
      const statuses = ['downloading', 'success', 'error', 'downloaded']
      expect(
        statuses.filter(status => button.classList.contains(status))
      ).toEqual(expected)
    })

    it('ignores a lost message', async () => {
      jest.spyOn(runtime, 'sendMessage').mockRejectedValue(new Error('gone'))
      const button = renderButton()

      checkHarvestButtonStatus(button, ref)

      await flushPromises()
      expect(button).not.toHaveClass('error')
    })

    it('keeps the status of a download started before the answer', async () => {
      let answer: (value: unknown) => void = () => undefined
      jest
        .spyOn(runtime, 'sendMessage')
        .mockReturnValueOnce(new Promise(resolve => (answer = resolve)))
        .mockReturnValue(new Promise(() => undefined))
      const button = renderButton()

      checkHarvestButtonStatus(button, ref)
      button.click()
      answer({ status: 'ok', payload: { isExist: true } })
      await flushPromises()

      expect(button).toHaveClass('downloading')
      expect(button).not.toHaveClass('downloaded')
    })

    it('restores partial-failed state and progress label from checkHarvestButtonStatus', async () => {
      jest.spyOn(runtime, 'sendMessage').mockResolvedValue({
        status: 'ok',
        payload: {
          isExist: false,
          deliveryStatus: DeliveryJobStatus.PartialFailed,
          completedCount: 1,
          totalCount: 3,
        },
      })
      const button = renderButton()

      checkHarvestButtonStatus(button, ref)
      await flushPromises()

      expect(button).toHaveClass('partial-failed')
      expect(button.getAttribute('title')).toBe('Media Harvest (1/3)')
    })
  })

  describe('end-to-end delivery status updates', () => {
    it('keeps downloading state when SW responds with Downloading', async () => {
      jest.spyOn(runtime, 'sendMessage').mockResolvedValue({
        status: 'ok',
        payload: { deliveryStatus: DeliveryJobStatus.Downloading },
      })
      const button = renderButton()

      button.click()
      await flushPromises()

      expect(button).toHaveClass('downloading')
      expect(button).not.toHaveClass('success')
    })

    it.each([
      {
        name: 'Completed marks button success',
        status: DeliveryJobStatus.Completed,
        completedCount: 2,
        totalCount: 2,
        expectedClass: 'success',
      },
      {
        name: 'PartialFailed marks button partial-failed with label',
        status: DeliveryJobStatus.PartialFailed,
        completedCount: 1,
        totalCount: 2,
        expectedClass: 'partial-failed',
        expectedLabel: 'Media Harvest (1/2)',
      },
      {
        name: 'Failed marks button error',
        status: DeliveryJobStatus.Failed,
        completedCount: 0,
        totalCount: 2,
        expectedClass: 'error',
      },
    ])(
      'handleThreadsDownloadStatusChangedMessage: $name',
      ({
        status,
        completedCount,
        totalCount,
        expectedClass,
        expectedLabel,
      }) => {
        const button = renderButton()
        button.classList.add('downloading')

        const handled = handleThreadsDownloadStatusChangedMessage({
          action: 'download-status-changed',
          payload: {
            platform: Platform.Threads,
            postId: ref.shortcode,
            status,
            completedCount,
            totalCount,
          },
        })

        expect(handled).toBe(true)
        expect(button).toHaveClass(expectedClass)
        if (expectedLabel) {
          expect(button.getAttribute('title')).toBe(expectedLabel)
        }
      }
    )
  })
})
