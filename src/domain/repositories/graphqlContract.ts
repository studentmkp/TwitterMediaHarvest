/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { GraphQLContract } from '#domain/valueObjects/graphqlContract'
import type { GraphQLOperation } from '#enums/graphqlOperation'

export interface IGraphQLContractRepository {
  get(operationName: GraphQLOperation): Promise<GraphQLContract | undefined>
  save(contract: GraphQLContract): Promise<UnsafeTask>
  invalidate(
    operationName: GraphQLOperation,
    queryId?: string
  ): Promise<UnsafeTask>
}
