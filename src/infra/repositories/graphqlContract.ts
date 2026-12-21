/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { IGraphQLContractRepository } from '#domain/repositories/graphqlContract'
import { GraphQLContract } from '#domain/valueObjects/graphqlContract'
import type { GraphQLOperation } from '#enums/graphqlOperation'
import type { IStorageProxy } from '#libs/storageProxy'
import type { GraphQLContractCollection, GraphQLContractItem } from '#schema'

const toContract = (item: GraphQLContractItem): GraphQLContract =>
  GraphQLContract.create({
    operationName: item.operationName as GraphQLOperation,
    queryId: item.queryId,
    ...(item.features !== undefined ? { features: item.features } : {}),
    ...(item.fieldToggles !== undefined
      ? { fieldToggles: item.fieldToggles }
      : {}),
    capturedAt: new Date(item.capturedAt),
    ...(item.invalidatedQueryId !== undefined
      ? { invalidatedQueryId: item.invalidatedQueryId }
      : {}),
  })

const toItem = (contract: GraphQLContract): GraphQLContractItem =>
  contract.mapBy(props => ({
    operationName: props.operationName,
    queryId: props.queryId,
    ...(props.features !== undefined ? { features: props.features } : {}),
    ...(props.fieldToggles !== undefined
      ? { fieldToggles: props.fieldToggles }
      : {}),
    capturedAt: props.capturedAt.getTime(),
    ...(props.invalidatedQueryId !== undefined
      ? { invalidatedQueryId: props.invalidatedQueryId }
      : {}),
  }))

export class LocalGraphQLContractRepository implements IGraphQLContractRepository {
  constructor(
    readonly storageProxy: IStorageProxy<GraphQLContractCollection>
  ) {}

  private async getCollection() {
    return this.storageProxy.getItemByDefaults({
      graphqlContractCollection:
        {} as GraphQLContractCollection['graphqlContractCollection'],
    })
  }

  private async saveCollection(
    collection: GraphQLContractCollection['graphqlContractCollection']
  ) {
    await this.storageProxy.setItem({ graphqlContractCollection: collection })
  }

  async get(
    operationName: GraphQLOperation
  ): Promise<GraphQLContract | undefined> {
    const { graphqlContractCollection } = await this.getCollection()
    const item = graphqlContractCollection[operationName]
    if (!item) return undefined

    const contract = toContract(item)
    return contract.isUsable ? contract : undefined
  }

  async save(contract: GraphQLContract): Promise<UnsafeTask> {
    const { graphqlContractCollection } = await this.getCollection()
    const existingItem = graphqlContractCollection[contract.operationName]
    const nextContract = existingItem
      ? toContract(existingItem).mergeWith(contract)
      : contract

    await this.saveCollection({
      ...graphqlContractCollection,
      [nextContract.operationName]: toItem(nextContract),
    })
  }

  async invalidate(
    operationName: GraphQLOperation,
    queryId?: string
  ): Promise<UnsafeTask> {
    const { graphqlContractCollection } = await this.getCollection()
    const existingItem = graphqlContractCollection[operationName]

    if (existingItem) {
      const invalidated = toContract(existingItem).markInvalidated(queryId)
      await this.saveCollection({
        ...graphqlContractCollection,
        [operationName]: toItem(invalidated),
      })
      return
    }

    if (queryId) {
      const tombstone = GraphQLContract.create({
        operationName,
        queryId,
        capturedAt: new Date(Date.now()),
        invalidatedQueryId: queryId,
      })
      await this.saveCollection({
        ...graphqlContractCollection,
        [operationName]: toItem(tombstone),
      })
    }
  }
}
