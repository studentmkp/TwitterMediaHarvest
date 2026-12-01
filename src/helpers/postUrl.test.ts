import Platform from '#enums/platform'
import { makePostUrl, makeUserUrl } from './postUrl'

describe('makePostUrl', () => {
  it.each([
    {
      name: 'x',
      platform: Platform.X,
      expected: 'https://x.com/i/web/status/1145141919810',
      postId: '1145141919810',
    },
    {
      name: 'threads',
      platform: Platform.Threads,
      expected: 'https://www.threads.com/@zuck/post/DfaNgswkQPG',
      postId: 'DfaNgswkQPG',
    },
  ])('makes the $name post url', ({ platform, postId, expected }) => {
    expect(makePostUrl(platform, { postId, username: 'zuck' })).toBe(expected)
  })
})

describe('makeUserUrl', () => {
  it.each([
    {
      name: 'x user by id',
      platform: Platform.X,
      userId: '4',
      expected: 'https://x.com/i/user/4',
    },
    {
      name: 'x user by username when the id is missing',
      platform: Platform.X,
      userId: '',
      expected: 'https://x.com/zuck',
    },
    {
      name: 'threads user by username',
      platform: Platform.Threads,
      userId: '314216',
      expected: 'https://www.threads.com/@zuck',
    },
  ])('makes the $name url', ({ platform, userId, expected }) => {
    expect(makeUserUrl(platform, { userId, username: 'zuck' })).toBe(expected)
  })
})
