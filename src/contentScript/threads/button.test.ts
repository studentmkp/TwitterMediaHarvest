/**
 * @jest-environment jsdom
 */
import { BUTTON_CLASS, makeHarvestButton } from './button'
import { POST_CONTAINER, findActionBar } from './post'
import { postHtml } from './test-utils/postHtml'
import { screen, waitFor } from '@testing-library/dom'
import { runtime } from 'webextension-polyfill'

jest.mock(
  '#assets/icons/twitter-download.svg',
  () => '<svg viewBox="0 0 24 24"><path></path><path></path><path></path></svg>'
)

const ref = { username: 'zuck', shortcode: 'DfaNgswkQPG' }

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
})
