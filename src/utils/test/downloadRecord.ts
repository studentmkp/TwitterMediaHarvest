import { DownloadRecord } from '#domain/valueObjects/downloadRecord'
import Platform from '#enums/platform'
import { generateDownloadConfig } from './downloadConfig'
import { generateTweetInfo } from './tweetInfo'
import { faker } from '@faker-js/faker/locale/en'

type DownloadRecordProps = ConstructorParameters<typeof DownloadRecord>[0]

export const generateDownloadRecord = (
  overrides: Partial<DownloadRecordProps> = {}
) =>
  new DownloadRecord({
    downloadConfig: generateDownloadConfig(),
    downloadId: faker.number.int(),
    platform: Platform.X,
    recordedAt: faker.date.past(),
    tweetInfo: generateTweetInfo(),
    ...overrides,
  })
