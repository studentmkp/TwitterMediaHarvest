import {
  extractMediaTweetsFromGraph,
  extractTweetByIdFromGraph,
} from './graphExtractor'
import fs from 'node:fs'
import path from 'node:path'

const readV2Fixture = (name: string) =>
  JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, 'v2/test-data', `${name}.json`),
      'utf-8'
    )
  )

const readV1Fixture = (name: string) =>
  JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, 'v1/test-data', `${name}.json`),
      'utf-8'
    )
  )

describe('graphExtractor', () => {
  it.each([
    { name: 'UserOriginalsTimeline', expectedCount: 11 },
    { name: 'SearchByRawQuery', expectedCount: 21 },
    { name: 'UserRepliesTimeline', expectedCount: 5 },
    { name: 'UserRepostsTimeline', expectedCount: 33 },
    { name: 'UserVideoTimeline', expectedCount: 19 },
    { name: 'UserPhotoTimeline', expectedCount: 19 },
    { name: 'likesQuery', expectedCount: 20 },
    { name: 'BookmarkTimeline', expectedCount: 15 },
    { name: 'tweetNotificationsQuery', expectedCount: 17 },
    { name: 'ListTimeline', expectedCount: 8 },
    { name: 'HomeTimeline', expectedCount: 36 },
    { name: 'TweetResultByRestId', expectedCount: 1 },
    { name: 'TweetDetail', expectedCount: 1 },
  ])(
    'extracts $expectedCount media tweets from v2 fixture $name',
    ({ name, expectedCount }) => {
      const tweets = extractMediaTweetsFromGraph(readV2Fixture(name))
      expect(tweets).toHaveLength(expectedCount)
    }
  )

  it.each([
    { name: 'NotificationDeviceFollow', minCount: 1 },
    { name: 'TweetDetail', minCount: 1 },
    { name: 'UserMedia', minCount: 1 },
    { name: 'UserPhotoTimeline', minCount: 2 },
    { name: 'UserTweets', minCount: 1 },
  ])('extracts media tweets from v1 fixture $name', ({ name, minCount }) => {
    const tweets = extractMediaTweetsFromGraph(readV1Fixture(name))
    expect(tweets.length).toBeGreaterThanOrEqual(minCount)
  })

  it('extracts tweets wrapped in unknown future GraphQL shapes', () => {
    const unknownEnvelope = {
      data: {
        brand_new_2027_feed: {
          items: [
            {
              arbitrary_wrapper: {
                __typename: 'Tweet',
                rest_id: '999001',
                core: {
                  user_results: {
                    result: {
                      __typename: 'User',
                      rest_id: 'u1',
                      core: { name: 'Future', screen_name: 'future_user' },
                      privacy: { protected: false },
                    },
                  },
                },
                details: {
                  created_at_ms: 1700000000000,
                  full_text: 'Future post',
                  hashtag_entities: [{ indices: [0, 7], text: 'future' }],
                },
                media_entities2: [
                  {
                    type: 'photo',
                    media_url_https: 'https://pbs.twimg.com/media/future.jpg',
                  },
                ],
              },
            },
          ],
        },
      },
    }

    const tweets = extractMediaTweetsFromGraph(unknownEnvelope)
    expect(tweets).toHaveLength(1)
    expect(tweets[0].id).toBe('999001')
    expect(tweets[0].images).toHaveLength(1)
  })

  it.each([
    {
      name: 'v1 quoted_status_result inside outer media tweet',
      payload: {
        outer: {
          __typename: 'Tweet',
          rest_id: '100',
          core: {
            user_results: {
              result: {
                id: 'u1',
                rest_id: '1',
                legacy: { name: 'Outer', screen_name: 'outer' },
              },
            },
          },
          legacy: {
            id_str: '100',
            created_at: 'Thu Apr 24 10:25:00 +0000 2025',
            full_text: 'outer',
            entities: { hashtags: [] },
            extended_entities: {
              media: [
                {
                  type: 'photo',
                  media_url_https: 'https://pbs.twimg.com/media/outer.jpg',
                },
              ],
            },
          },
          quoted_status_result: {
            result: {
              __typename: 'Tweet',
              rest_id: '200',
              core: {
                user_results: {
                  result: {
                    id: 'u2',
                    rest_id: '2',
                    legacy: { name: 'Quoted', screen_name: 'quoted' },
                  },
                },
              },
              legacy: {
                id_str: '200',
                created_at: 'Thu Apr 24 10:20:00 +0000 2025',
                full_text: 'quoted',
                entities: { hashtags: [] },
                extended_entities: {
                  media: [
                    {
                      type: 'photo',
                      media_url_https: 'https://pbs.twimg.com/media/quoted.jpg',
                    },
                  ],
                },
              },
            },
          },
        },
      },
      expectedIds: ['100', '200'],
    },
    {
      name: 'v2 quoted_tweet_results inside text-only outer tweet',
      payload: {
        outer: {
          __typename: 'Tweet',
          rest_id: '300',
          core: {
            user_results: {
              result: {
                __typename: 'User',
                rest_id: '3',
                core: { name: 'Outer', screen_name: 'outer' },
                privacy: { protected: false },
              },
            },
          },
          details: { created_at_ms: 1700000000000, full_text: 'quoting' },
          quoted_tweet_results: {
            result: {
              __typename: 'Tweet',
              rest_id: '400',
              core: {
                user_results: {
                  result: {
                    __typename: 'User',
                    rest_id: '4',
                    core: { name: 'Inner', screen_name: 'inner' },
                    privacy: { protected: false },
                  },
                },
              },
              details: {
                created_at_ms: 1700000000000,
                full_text: 'quoted pic',
              },
              media_entities2: [
                {
                  type: 'photo',
                  media_url_https: 'https://pbs.twimg.com/media/inner.jpg',
                },
              ],
            },
          },
        },
      },
      expectedIds: ['400'],
    },
  ])('extracts quote tweets: $name', ({ payload, expectedIds }) => {
    const tweets = extractMediaTweetsFromGraph(payload)
    expect(tweets.map(t => t.id)).toEqual(expectedIds)
  })

  it('extracts X Article cover_media and media_entities images with deduplication', () => {
    const articleTweet = {
      __typename: 'Tweet',
      rest_id: '555001',
      core: {
        user_results: {
          result: {
            __typename: 'User',
            rest_id: '5',
            core: { name: 'Writer', screen_name: 'writer' },
            privacy: { protected: false },
          },
        },
      },
      details: {
        created_at_ms: 1700000000000,
        full_text: 'Long article',
      },
      article: {
        article_results: {
          result: {
            cover_media: {
              media_info: {
                original_img_url: 'https://pbs.twimg.com/media/cover.jpg',
              },
            },
            media_entities: [
              {
                media_info: {
                  original_img_url: 'https://pbs.twimg.com/media/cover.jpg',
                },
              },
              {
                media_info: {
                  original_img_url: 'https://pbs.twimg.com/media/inline1.png',
                },
              },
            ],
          },
        },
      },
    }

    const tweets = extractMediaTweetsFromGraph({ data: { articleTweet } })
    expect(tweets).toHaveLength(1)
    expect(tweets[0].images.map(img => img.mapBy(p => p.url))).toEqual([
      'https://pbs.twimg.com/media/cover.jpg',
      'https://pbs.twimg.com/media/inline1.png',
    ])
  })

  it.each([
    { name: 'MediaGrid before Full', order: 'grid-first' },
    { name: 'Full before MediaGrid', order: 'full-first' },
  ])('prefers Full tweet quality over MediaGrid ($name)', ({ order }) => {
    const mediaGridTweet = {
      __typename: 'Tweet',
      rest_id: '2072275115983970427',
      core: {
        user_results: {
          result: {
            __typename: 'User',
            rest_id: '1',
            core: { name: 'User', screen_name: 'user' },
          },
        },
      },
      details: { full_text: 'grid text' },
      media_entities2: [
        { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/a.jpg' },
      ],
    }

    const fullTweet = {
      __typename: 'Tweet',
      rest_id: '2072275115983970427',
      core: {
        user_results: {
          result: {
            __typename: 'User',
            rest_id: '1',
            core: { name: 'User', screen_name: 'user' },
            privacy: { protected: true },
          },
        },
      },
      details: { created_at_ms: 1700000000000, full_text: 'full text' },
      media_entities2: [
        { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/a.jpg' },
      ],
    }

    const list =
      order === 'grid-first'
        ? [mediaGridTweet, fullTweet]
        : [fullTweet, mediaGridTweet]
    const tweets = extractMediaTweetsFromGraph({ list })

    expect(tweets).toHaveLength(1)
    expect(tweets[0].isPrivate).toBe(true)
    expect(tweets[0].content).toBe('full text')
  })

  it('safely handles circular references and deep nesting beyond MAX_DEPTH', () => {
    const cyclic: Record<string, unknown> = { name: 'root' }
    cyclic.self = cyclic

    let deep: Record<string, unknown> = {
      __typename: 'Tweet',
      rest_id: 'too-deep',
      core: {
        user_results: {
          result: {
            __typename: 'User',
            rest_id: '1',
            core: { name: 'Deep', screen_name: 'deep' },
            privacy: { protected: false },
          },
        },
      },
      details: { created_at_ms: 1700000000000, full_text: 'deep' },
      media_entities2: [
        { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/d.jpg' },
      ],
    }
    for (let i = 0; i < 40; i += 1) {
      deep = { child: deep }
    }

    expect(() => extractMediaTweetsFromGraph({ cyclic, deep })).not.toThrow()
    expect(extractMediaTweetsFromGraph({ cyclic, deep })).toHaveLength(0)
  })

  it.each([
    {
      name: 'v2 TweetDetail fixture',
      fixture: () => readV2Fixture('TweetDetail'),
      getTargetId: (data: unknown) => extractMediaTweetsFromGraph(data)[0].id,
    },
    {
      name: 'v2 TweetResultByRestId fixture',
      fixture: () => readV2Fixture('TweetResultByRestId'),
      getTargetId: (data: unknown) => extractMediaTweetsFromGraph(data)[0].id,
    },
    {
      name: 'v1 TweetDetail fixture',
      fixture: () => readV1Fixture('TweetDetail'),
      getTargetId: (data: unknown) => extractMediaTweetsFromGraph(data)[0].id,
    },
  ])(
    'extractTweetByIdFromGraph locates target tweet in $name',
    ({ fixture, getTargetId }) => {
      const data = fixture()
      const targetId = getTargetId(data)
      const tweet = extractTweetByIdFromGraph(data, targetId)

      expect(tweet).toBeDefined()
      expect(tweet?.id).toBe(targetId)
    }
  )
})
