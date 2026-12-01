/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import Platform from '#enums/platform'

type PostRef = {
  /** Tweet id on X, shortcode on Threads. */
  postId: string
  username: string
}

type UserRef = {
  userId: string
  username: string
}

export const makePostUrl = (
  platform: Platform,
  { postId, username }: PostRef
): string => {
  switch (platform) {
    case Platform.Threads:
      return `https://www.threads.com/@${username}/post/${postId}`

    case Platform.X:
      return `https://x.com/i/web/status/${postId}`
  }
}

export const makeUserUrl = (
  platform: Platform,
  { userId, username }: UserRef
): string => {
  switch (platform) {
    case Platform.Threads:
      return `https://www.threads.com/@${username}`

    case Platform.X:
      return userId
        ? `https://x.com/i/user/${userId}`
        : `https://x.com/${username}`
  }
}
