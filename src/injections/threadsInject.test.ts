/**
 * @jest-environment jsdom
 */
import { collectPostData, dispatchPostData } from './threadsInject'

const script = (body: string, attrs = 'type="application/json" data-sjs') =>
  `<script ${attrs}>${body}</script>`

const post = '{"media":{"code":"A","media_type":1}}'

describe('Threads inject', () => {
  afterEach(() => {
    document.head.innerHTML = ''
    document.body.innerHTML = ''
  })

  it.each([
    { name: 'post data', html: script(post), expected: [post] },
    { name: 'other data', html: script('{"config":1}'), expected: [] },
    {
      name: 'post data without data-sjs',
      html: script(post, 'type="application/json"'),
      expected: [],
    },
    {
      name: 'post data in a JS script',
      html: script(post, 'type="text/plain" data-sjs'),
      expected: [],
    },
    {
      name: 'several scripts',
      html: script(post) + script('{}') + script(post),
      expected: [post, post],
    },
  ])('collects $name', ({ html, expected }) => {
    document.body.innerHTML = html
    expect(collectPostData()).toEqual(expected)
  })

  it('dispatches each post data on the document', () => {
    document.body.innerHTML = script(post) + script(post)
    const listener = jest.fn()
    document.addEventListener('mh:threads-response', listener)

    dispatchPostData()

    expect(listener).toHaveBeenCalledTimes(2)
    expect(listener.mock.calls[0][0].detail).toEqual({ body: post })
    document.removeEventListener('mh:threads-response', listener)
  })
})
