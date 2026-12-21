import {
  GraphQLContractSource,
  GraphQLOperation,
} from '#enums/graphqlOperation'
import { LocalGraphQLContractRepository } from '#infra/repositories/graphqlContract'
import { CaptureGraphQLContractMessage } from '#libs/webExtMessage'
import { InMemoryStorageProxy } from '#mocks/storageProxy'
import type { GraphQLContractCollection } from '#schema'
import captureGraphQLContractHandler from './captureGraphQLContract'
import type { Runtime } from 'webextension-polyfill'

describe('captureGraphQLContractHandler', () => {
  let repo: LocalGraphQLContractRepository

  beforeEach(() => {
    repo = new LocalGraphQLContractRepository(
      new InMemoryStorageProxy<GraphQLContractCollection>()
    )
  })

  it('persists valid GraphQL contract messages and responds ok', async () => {
    const handler = captureGraphQLContractHandler({ graphqlContractRepo: repo })
    const response = jest.fn()
    const message = new CaptureGraphQLContractMessage({
      operationName: GraphQLOperation.TweetDetail,
      queryId: 'fresh-q',
      features: { feat_a: true },
      fieldToggles: { toggle_a: false },
      source: GraphQLContractSource.Network,
    })

    await handler({
      message: message.toObject(),
      sender: {} as Runtime.MessageSender,
      response,
    })

    expect(response).toHaveBeenCalledWith({ status: 'ok' })
    const stored = await repo.get(GraphQLOperation.TweetDetail)
    expect(stored?.queryId).toBe('fresh-q')
    expect(stored?.features).toEqual({ feat_a: true })
    expect(stored?.fieldToggles).toEqual({ toggle_a: false })
  })

  it('returns error response for invalid messages', async () => {
    const handler = captureGraphQLContractHandler({ graphqlContractRepo: repo })
    const response = jest.fn()

    await handler({
      message: { action: 'capture-graphql-contract', payload: {} },
      sender: {} as Runtime.MessageSender,
      response,
    })

    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'error' })
    )
  })
})
