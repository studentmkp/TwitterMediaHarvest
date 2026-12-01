import Platform from '#enums/platform'
import { generateTweetMediaFile } from '#utils/test/tweetMediaFile'

describe('unit test for TweetMediaFile as NamableMediaFile', () => {
  const mediaFile = generateTweetMediaFile()
  const props = mediaFile.mapBy(props => props)
  const user = props.tweetUser.mapBy(props => props)

  it.each([
    { field: 'account', expected: user.screenName },
    { field: 'accountId', expected: user.userId },
    { field: 'postId', expected: props.tweetId },
    { field: 'serial', expected: props.serial },
    { field: 'hash', expected: props.hash },
    { field: 'ext', expected: props.ext },
    { field: 'createdAt', expected: props.createdAt },
    { field: 'platform', expected: Platform.X },
  ] as const)('exposes $field', ({ field, expected }) => {
    expect(mediaFile[field]).toBe(expected)
  })
})
