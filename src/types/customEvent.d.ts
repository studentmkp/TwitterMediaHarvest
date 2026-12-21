declare namespace MediaHarvest {
  interface MediaResponseDetail {
    path: string
    status: number
    body: string
  }

  interface TxIdRequestDetail {
    uuid: string
    path: string
    method: string
  }

  interface TxIdResponseDetail {
    uuid: string
    value: string
  }

  interface ThreadsResponseDetail {
    body: string
  }

  interface GraphQLContractDetail {
    operationName: import('#enums/graphqlOperation').GraphQLOperation
    queryId: string
    features?: Record<string, boolean>
    fieldToggles?: Record<string, boolean>
    source: import('#enums/graphqlOperation').GraphQLContractSource
  }
}

interface CustomEventMap {
  'mh:media-response': CustomEvent<MediaHarvest.MediaResponseDetail>
  'mh:graphql-contract': CustomEvent<MediaHarvest.GraphQLContractDetail>
  'mh:tx-id:request': CustomEvent<MediaHarvest.TxIdRequestDetail>
  'mh:tx-id:response': CustomEvent<MediaHarvest.TxIdResponseDetail>
  'mh:threads-response': CustomEvent<MediaHarvest.ThreadsResponseDetail>
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface DocumentEventMap extends CustomEventMap {}
