/**
 * @jest-environment jsdom
 */
import { BUTTON_CLASS } from './button'
import { addHarvestButtons, observeThreads } from './observer'
import { postHtml, quoteHtml } from './test-utils/postHtml'
import { REPOST_ORIGINAL, repostHtml } from './test-utils/repostHtml'
import { waitFor } from '@testing-library/dom'
import { runtime } from 'webextension-polyfill'

jest.mock(
  '#assets/icons/twitter-download.svg',
  () => '<svg viewBox="0 0 24 24"><path></path></svg>'
)

const setPath = (path: string) => history.replaceState(null, '', path)
const buttons = () => document.querySelectorAll(`.${BUTTON_CLASS}`)

describe('Threads observer', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    setPath('/@zuck/post/DfaNgswkQPG')
  })
  afterEach(() => {
    jest.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it.each([
    { name: 'image post', html: postHtml(), expected: 1 },
    { name: 'video post', html: postHtml({ media: 'video' }), expected: 1 },
    { name: 'text post', html: postHtml({ media: 'none' }), expected: 0 },
    {
      name: 'post and replies with media',
      html: postHtml() + postHtml({ href: '/@a/post/B1' }),
      expected: 2,
    },
    {
      name: 'post without permalink',
      html: postHtml({ href: '/@zuck' }),
      expected: 0,
    },
    {
      name: 'text post quoting a post with media',
      html: postHtml({ media: 'none', quote: quoteHtml() }),
      expected: 0,
    },
  ])('adds buttons to a $name', ({ html, expected }) => {
    document.body.innerHTML = html
    addHarvestButtons()
    expect(buttons()).toHaveLength(expected)
  })

  it('appends the button at the end of the action bar', () => {
    document.body.innerHTML = postHtml()
    addHarvestButtons()
    expect(document.querySelector('.bar')!.lastElementChild).toHaveClass(
      BUTTON_CLASS
    )
  })

  it.each([
    { name: 'home feed', path: '/' },
    { name: 'profile', path: '/@zuck' },
    { name: 'profile reposts', path: '/@zuck/reposts' },
    { name: 'search results', path: '/search?q=cat&serp_type=default' },
  ])('adds buttons on the $name', ({ path }) => {
    setPath(path)
    document.body.innerHTML = postHtml() + postHtml({ href: '/@a/post/B1' })
    addHarvestButtons()
    expect(buttons()).toHaveLength(2)
  })

  it('downloads the original post from a repost on the Reposts tab', () => {
    const sendMessage = jest
      .spyOn(runtime, 'sendMessage')
      .mockResolvedValue({ status: 'ok', payload: { isExist: false } })
    setPath('/@zuck/reposts')
    document.body.innerHTML = repostHtml

    addHarvestButtons()
    const button = buttons()[0] as HTMLElement
    button.click()

    expect(buttons()).toHaveLength(1)
    expect(sendMessage).toHaveBeenCalledWith({
      action: 'download-threads-media',
      payload: {
        postId: REPOST_ORIGINAL.shortcode,
        username: REPOST_ORIGINAL.username,
      },
    })
  })

  it('adds one button however often it runs', () => {
    document.body.innerHTML = postHtml()
    addHarvestButtons()
    addHarvestButtons()
    expect(buttons()).toHaveLength(1)
  })

  it('checks the download history of each new button once', () => {
    const sendMessage = jest
      .spyOn(runtime, 'sendMessage')
      .mockResolvedValue({ status: 'ok', payload: { isExist: false } })
    document.body.innerHTML = postHtml() + postHtml({ href: '/@a/post/B1' })

    addHarvestButtons()
    addHarvestButtons()

    expect(sendMessage.mock.calls).toEqual([
      [
        {
          action: 'check-download-history',
          payload: { tweetId: 'threads:DfaNgswkQPG' },
        },
      ],
      [
        {
          action: 'check-download-history',
          payload: { tweetId: 'threads:B1' },
        },
      ],
    ])
  })

  it('shows a downloaded post as downloaded', async () => {
    jest
      .spyOn(runtime, 'sendMessage')
      .mockResolvedValue({ status: 'ok', payload: { isExist: true } })
    document.body.innerHTML = postHtml()

    addHarvestButtons()

    await waitFor(() => expect(buttons()[0]).toHaveClass('downloaded'))
  })

  it('adds buttons to posts rendered later', async () => {
    const observer = observeThreads(document.body)
    document.body.insertAdjacentHTML('beforeend', postHtml())

    await waitFor(() => expect(buttons()).toHaveLength(1))
    observer.disconnect()
  })
})
