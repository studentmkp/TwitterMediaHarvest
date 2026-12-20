import { WebExtAction } from './base'
import { DownloadThreadsMediaMessage } from './downloadThreadsMedia'

describe('DownloadThreadsMediaMessage', () => {
  const payload = { postId: 'DfaNgswkQPG', username: 'zuck' }

  it('round-trips through validate', () => {
    const message = new DownloadThreadsMediaMessage(payload)
    const { value, error } = DownloadThreadsMediaMessage.validate(
      message.toObject()
    )

    expect(error).toBeUndefined()
    expect(value?.payload).toEqual(payload)
  })

  it.each([
    { name: 'not an object', message: '123' },
    {
      name: 'missing username',
      message: {
        action: WebExtAction.DownloadThreadsMedia,
        payload: { postId: 'A' },
      },
    },
    {
      name: 'action of X download',
      message: { action: WebExtAction.DownloadMedia, payload },
    },
  ])('rejects $name', ({ message }) => {
    const { value, error } = DownloadThreadsMediaMessage.validate(message)

    expect(error).toBeDefined()
    expect(value).toBeUndefined()
  })

  it.each([
    {
      name: 'ok',
      args: [true] as const,
      expected: { status: 'ok', payload: {} },
    },
    {
      name: 'error',
      args: [false, 'nope'] as const,
      expected: { status: 'error', reason: 'nope' },
    },
  ])('makes $name response', ({ args, expected }) => {
    const message = new DownloadThreadsMediaMessage(payload)
    // @ts-expect-error overloads are picked by the row
    expect(message.makeResponse(...args)).toEqual(expected)
  })
})
