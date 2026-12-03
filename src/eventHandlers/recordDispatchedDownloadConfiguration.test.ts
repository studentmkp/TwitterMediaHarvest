import BrowserDownloadDispatched from '#domain/events/BrowserDownloadDispatched'
import { DownloadConfig } from '#domain/valueObjects/downloadConfig'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import ConflictAction from '#enums/ConflictAction'
import Platform from '#enums/platform'
import { recordDispatchedDownloadConfiguration } from '#eventHandlers/recordDispatchedDownloadConfiguration'
import { getEventPublisher } from '#infra/eventPublisher'
import { MockDownloadRecordRepo } from '#mocks/repositories/downloadRecord'

const publisher = getEventPublisher()

const mockDownloadRecordRepo = new MockDownloadRecordRepo()

afterAll(() => {
  publisher.clearHandlers('download:status:dispatched:browser')
  jest.clearAllMocks()
})

beforeAll(() =>
  publisher.register(
    'download:status:dispatched:browser',
    recordDispatchedDownloadConfiguration(mockDownloadRecordRepo)
  )
)

it.each([
  { name: 'an X download', platform: Platform.X },
  { name: 'a Threads download', platform: Platform.Threads },
])('records the platform of $name', async ({ platform }) => {
  const mockRecordSaving = jest
    .spyOn(mockDownloadRecordRepo, 'save')
    .mockImplementation(jest.fn())

  const event = new BrowserDownloadDispatched({
    id: 114514,
    config: new DownloadConfig({
      conflictAction: ConflictAction.Overwrite,
      filename: 'filename',
      saveAs: true,
      url: 'https://example.com',
    }),
    tweetInfo: new TweetInfo({ screenName: 'zuck', tweetId: 'DfaNgswkQPG' }),
    platform,
  })

  await publisher.publish(event)
  const [record] = mockRecordSaving.mock.calls.at(-1) ?? []
  expect(record?.mapBy(props => props.platform)).toBe(platform)
})
