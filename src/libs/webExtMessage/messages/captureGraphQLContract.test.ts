import {
  GraphQLContractSource,
  GraphQLOperation,
} from '#enums/graphqlOperation'
import { WebExtAction } from './base'
import { CaptureGraphQLContractMessage } from './captureGraphQLContract'

describe('CaptureGraphQLContractMessage', () => {
  it.each([
    {
      name: 'full network TweetDetail contract',
      payload: {
        operationName: GraphQLOperation.TweetDetail,
        queryId: 'abc123',
        features: { flag_a: true, flag_b: false },
        fieldToggles: { toggle_a: true },
        source: GraphQLContractSource.Network,
      },
    },
    {
      name: 'webpack TweetResultByRestId contract without optional maps',
      payload: {
        operationName: GraphQLOperation.TweetResultByRestId,
        queryId: 'xyz789',
        source: GraphQLContractSource.Webpack,
      },
    },
  ])('validates valid message: $name', ({ payload }) => {
    const message = new CaptureGraphQLContractMessage(payload)
    const { value, error } = CaptureGraphQLContractMessage.validate(
      message.toObject()
    )

    expect(error).toBeUndefined()
    expect(value?.payload).toEqual(payload)
  })

  it.each([
    {
      name: 'untracked operationName',
      raw: {
        action: WebExtAction.CaptureGraphQLContract,
        payload: {
          operationName: 'HomeTimeline',
          queryId: 'abc123',
          source: 'network',
        },
      },
    },
    {
      name: 'empty queryId',
      raw: {
        action: WebExtAction.CaptureGraphQLContract,
        payload: {
          operationName: 'TweetDetail',
          queryId: '',
          source: 'network',
        },
      },
    },
    {
      name: 'non-boolean feature value',
      raw: {
        action: WebExtAction.CaptureGraphQLContract,
        payload: {
          operationName: 'TweetDetail',
          queryId: 'abc123',
          features: { flag_a: 'true' },
          source: 'network',
        },
      },
    },
    {
      name: 'invalid source',
      raw: {
        action: WebExtAction.CaptureGraphQLContract,
        payload: {
          operationName: 'TweetDetail',
          queryId: 'abc123',
          source: 'dom',
        },
      },
    },
    {
      name: 'non-object message',
      raw: 'invalid',
    },
  ])('rejects invalid message: $name', ({ raw }) => {
    const { value, error } = CaptureGraphQLContractMessage.validate(raw)

    expect(value).toBeUndefined()
    expect(error).toBeDefined()
  })

  it('makes ok and error responses', () => {
    const message = new CaptureGraphQLContractMessage({
      operationName: GraphQLOperation.TweetDetail,
      queryId: 'abc',
      source: GraphQLContractSource.Network,
    })

    expect(message.makeResponse(true)).toEqual({ status: 'ok' })
    expect(message.makeResponse(false, 'failed')).toEqual({
      status: 'error',
      reason: 'failed',
    })
  })
})
