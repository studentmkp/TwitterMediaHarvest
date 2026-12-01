/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { DomainEvent } from './base'

export type ThreadsPostRef = {
  shortcode: string
  username: string
}

export default abstract class ThreadsPostInteracted
  extends DomainEvent
  implements ThreadsPostEvent
{
  readonly shortcode: string
  readonly username: string

  constructor(
    name: DomainEvent['name'],
    { shortcode, username }: ThreadsPostRef
  ) {
    super(name)
    this.shortcode = shortcode
    this.username = username
  }
}
