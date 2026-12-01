/**
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { ValueObject } from './base'

export type ThreadsAuthorProps = {
  /** Threads user pk. */
  userId: string
  username: string
  displayName: string
}

export class ThreadsAuthor extends ValueObject<ThreadsAuthorProps> {
  get userId() {
    return this.props.userId
  }

  get username() {
    return this.props.username
  }

  static create(props: ThreadsAuthorProps) {
    return new ThreadsAuthor(props)
  }
}
