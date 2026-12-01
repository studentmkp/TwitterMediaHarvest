import { WebExtAction } from './base'
import { CaptureThreadsResponseMessage } from './captureThreadsResponse'

describe('CaptureThreadsResponseMessage', () => {
  it('round-trips through validate', () => {
    const message = new CaptureThreadsResponseMessage({ body: '{}' })
    const { value, error } = CaptureThreadsResponseMessage.validate(
      message.toObject()
    )

    expect(error).toBeUndefined()
    expect(value?.payload).toEqual({ body: '{}' })
  })

  it.each([
    { name: 'not an object', message: '123' },
    {
      name: 'missing body',
      message: { action: WebExtAction.CaptureThreadsResponse, payload: {} },
    },
    {
      name: 'action of X capture',
      message: {
        action: WebExtAction.CaptureResponse,
        payload: { body: '{}' },
      },
    },
  ])('rejects $name', ({ message }) => {
    const { value, error } = CaptureThreadsResponseMessage.validate(message)

    expect(error).toBeDefined()
    expect(value).toBeUndefined()
  })
})
