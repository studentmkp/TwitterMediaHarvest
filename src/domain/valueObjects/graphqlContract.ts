/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { GraphQLOperation } from '#enums/graphqlOperation'
import { ValueObject } from './base'

export type GraphQLContractProps = {
  operationName: GraphQLOperation
  queryId: string
  features?: Record<string, boolean>
  fieldToggles?: Record<string, boolean>
  capturedAt: Date
  invalidatedQueryId?: string
}

const booleanMapEquals = (
  a: Record<string, boolean> | undefined,
  b: Record<string, boolean> | undefined
): boolean => {
  if (a === b) return true
  if (!a || !b) return false
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  return keysA.every(key => Object.hasOwn(b, key) && a[key] === b[key])
}

export class GraphQLContract extends ValueObject<GraphQLContractProps> {
  get operationName(): GraphQLOperation {
    return this.props.operationName
  }

  get queryId(): string {
    return this.props.queryId
  }

  get features(): Record<string, boolean> | undefined {
    return this.props.features
  }

  get fieldToggles(): Record<string, boolean> | undefined {
    return this.props.fieldToggles
  }

  get capturedAt(): Date {
    return this.props.capturedAt
  }

  get invalidatedQueryId(): string | undefined {
    return this.props.invalidatedQueryId
  }

  get isUsable(): boolean {
    return (
      this.props.queryId.length > 0 &&
      this.props.queryId !== this.props.invalidatedQueryId
    )
  }

  mergeWith(incoming: GraphQLContract): GraphQLContract {
    const isSameAsInvalidated =
      this.props.invalidatedQueryId !== undefined &&
      incoming.queryId === this.props.invalidatedQueryId

    if (isSameAsInvalidated) {
      const hasUpdatedFeatures =
        incoming.features !== undefined &&
        !booleanMapEquals(incoming.features, this.props.features)
      const hasUpdatedFieldToggles =
        incoming.fieldToggles !== undefined &&
        !booleanMapEquals(incoming.fieldToggles, this.props.fieldToggles)

      if (!hasUpdatedFeatures && !hasUpdatedFieldToggles) {
        return this
      }

      return new GraphQLContract({
        operationName: incoming.operationName,
        queryId: incoming.queryId,
        ...(incoming.features !== undefined
          ? { features: incoming.features }
          : this.props.features !== undefined
            ? { features: this.props.features }
            : {}),
        ...(incoming.fieldToggles !== undefined
          ? { fieldToggles: incoming.fieldToggles }
          : this.props.fieldToggles !== undefined
            ? { fieldToggles: this.props.fieldToggles }
            : {}),
        capturedAt: incoming.capturedAt,
      })
    }

    const features =
      incoming.features !== undefined
        ? incoming.features
        : this.isUsable
          ? this.props.features
          : undefined

    const fieldToggles =
      incoming.fieldToggles !== undefined
        ? incoming.fieldToggles
        : this.isUsable
          ? this.props.fieldToggles
          : undefined

    return new GraphQLContract({
      operationName: incoming.operationName,
      queryId: incoming.queryId,
      ...(features !== undefined ? { features } : {}),
      ...(fieldToggles !== undefined ? { fieldToggles } : {}),
      capturedAt: incoming.capturedAt,
    })
  }

  markInvalidated(queryId?: string): GraphQLContract {
    return new GraphQLContract({
      ...this.props,
      invalidatedQueryId: queryId ?? this.props.queryId,
    })
  }

  static create(props: GraphQLContractProps): GraphQLContract {
    return new GraphQLContract(props)
  }
}
