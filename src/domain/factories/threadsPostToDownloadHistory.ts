/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import {
  DownloadHistory,
  DownloadHistoryId,
} from '#domain/entities/downloadHistory'
import { DownloadHistoryTweetUser } from '#domain/valueObjects/downloadHistoryTweetUser'
import type { ThreadsPost } from '#domain/valueObjects/threadsPost'
import Platform from '#enums/platform'
import type { Factory } from './base'

export const threadsPostToDownloadHistory: Factory<
  ThreadsPost,
  DownloadHistory
> = post => {
  const thumbnail = post.medias
    .find(media => !media.isVideo)
    ?.mapBy(props => props.url)

  return new DownloadHistory(
    DownloadHistoryId.fromPost(Platform.Threads, post.shortcode),
    {
      platform: Platform.Threads,
      mediaType: post.mediaType,
      downloadTime: new Date(),
      // Threads posts have no hashtags, only a topic.
      hashtags: [],
      tweetTime: post.mapBy(props => props.createdAt),
      thumbnail,
      tweetUser: post.author.mapBy(
        ({ userId, username, displayName }) =>
          new DownloadHistoryTweetUser({
            userId,
            screenName: username,
            displayName,
          })
      ),
    }
  )
}
