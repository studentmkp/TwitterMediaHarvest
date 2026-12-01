/**
 * @jest-environment jsdom
 */
import {
  POST_CONTAINER,
  findActionBar,
  getPostRef,
  hasMedia,
  isPostPage,
  parsePostPath,
} from './post'
import { postHtml, quoteHtml } from './test-utils/postHtml'

const render = (html: string) => {
  document.body.innerHTML = html
  return document.querySelector(POST_CONTAINER)!
}

describe('Threads post DOM', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it.each([
    {
      name: 'post path',
      path: '/@zuck/post/DfaNgswkQPG',
      expected: { username: 'zuck', shortcode: 'DfaNgswkQPG' },
    },
    {
      name: 'media sub path',
      path: '/@johncarroll.us/post/DeZvZZwHOP0/media',
      expected: { username: 'johncarroll.us', shortcode: 'DeZvZZwHOP0' },
    },
    {
      name: 'shortcode with dash and underscore',
      path: '/@a_b/post/Df-_x1',
      expected: { username: 'a_b', shortcode: 'Df-_x1' },
    },
    { name: 'profile', path: '/@zuck', expected: undefined },
    { name: 'home', path: '/', expected: undefined },
    { name: 'search', path: '/search', expected: undefined },
  ])('parses $name', ({ path, expected }) => {
    expect(parsePostPath(path)).toEqual(expected)
    expect(isPostPage(path)).toBe(expected !== undefined)
  })

  it.each([
    { name: 'relative link', href: '/@zuck/post/DfaNgswkQPG' },
    {
      name: 'absolute link',
      href: 'https://www.threads.com/@zuck/post/DfaNgswkQPG',
    },
  ])('gets the post from its permalink ($name)', ({ href }) => {
    expect(getPostRef(render(postHtml({ href })))).toEqual({
      username: 'zuck',
      shortcode: 'DfaNgswkQPG',
    })
  })

  it('does not take the permalink of a quoted post', () => {
    const container = render(postHtml({ href: '/@zuck', quote: quoteHtml() }))
    expect(getPostRef(container)).toBeUndefined()
  })

  it.each([
    { name: 'image', media: 'image' as const, quote: '', expected: true },
    { name: 'video', media: 'video' as const, quote: '', expected: true },
    { name: 'text', media: 'none' as const, quote: '', expected: false },
    {
      name: 'text quoting a post with media',
      media: 'none' as const,
      quote: quoteHtml(),
      expected: false,
    },
  ])('tells if a post has media ($name)', ({ media, quote, expected }) => {
    expect(hasMedia(render(postHtml({ media, quote })))).toBe(expected)
  })

  it.each([
    { name: 'save button', actions: 5, expected: true },
    { name: 'no save button', actions: 4, expected: true },
    { name: 'reply composer', actions: 3, expected: false },
    { name: 'no buttons', actions: 0, expected: false },
  ])('finds the action bar ($name)', ({ actions, expected }) => {
    const bar = findActionBar(render(postHtml({ actions })))
    expect(bar !== undefined).toBe(expected)
    if (bar) expect(bar).toHaveClass('bar')
  })

  it('finds the bar of the post, not of a quoted post', () => {
    const container = render(
      postHtml({ actions: 0, quote: quoteHtml({ actions: 5 }) })
    )
    expect(findActionBar(container)).toBeUndefined()
  })
})
