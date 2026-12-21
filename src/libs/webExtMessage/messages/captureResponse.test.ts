import { CaptureResponseMessage, ResponseType } from './captureResponse'

describe('unit test for capture response web ext message', () => {
  it.each([
    { name: 'known response type', type: ResponseType.TweetDetail },
    { name: 'generic GraphQL type', type: ResponseType.GraphQL },
    { name: 'unknown future endpoint name', type: 'FutureAwesomeTimeline' },
  ])('can validate valid message ($name)', ({ type }) => {
    const message = new CaptureResponseMessage({
      type,
      body: 'test body',
    })
    const { value, error } = CaptureResponseMessage.validate(message.toObject())

    expect(value).toBeDefined()
    expect(error).toBeUndefined()
  })

  it.each([
    { name: 'primitive value', raw: '123' },
    {
      name: 'empty type string',
      raw: { action: 'capture-response', payload: { type: '', body: '{}' } },
    },
  ])('can validate invalid message ($name)', ({ raw }) => {
    const { value, error } = CaptureResponseMessage.validate(raw)

    expect(error).toBeDefined()
    expect(value).toBeUndefined()
  })

  it('can make response', () => {
    const message = new CaptureResponseMessage({
      type: ResponseType.TweetDetail,
      body: 'test body',
    })

    const okResp = message.makeResponse(true)
    expect(okResp.status).toBe('ok')

    const errResp = message.makeResponse(false, 'error message')
    expect(errResp.status).toBe('error')
    expect(errResp.reason).toBe('error message')
  })
})
