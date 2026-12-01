import Platform from '#enums/platform'
import { DownloadHistoryId } from './downloadHistory'

describe('unit test for download history id', () => {
  it.each([
    {
      name: 'keeps the bare tweet id for x',
      platform: Platform.X,
      postId: '1145141919810',
      expected: '1145141919810',
    },
    {
      name: 'prefixes the shortcode for threads',
      platform: Platform.Threads,
      postId: 'C8abcXYZ',
      expected: 'threads:C8abcXYZ',
    },
  ])('$name', ({ platform, postId, expected }) => {
    expect(DownloadHistoryId.fromPost(platform, postId).value).toBe(expected)
  })
})
