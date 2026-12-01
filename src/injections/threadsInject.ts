/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { ThreadsEvent } from '../contentScript/threads/event'

/** The server renders the page data into these JSON scripts. */
const DATA_SCRIPT = 'script[type="application/json"][data-sjs]'

/** Only scripts with media are worth sending. */
const POST_MARKER = '"media_type"'

export const collectPostData = (root: ParentNode = document): string[] =>
  [...root.querySelectorAll<HTMLScriptElement>(DATA_SCRIPT)]
    .map(script => script.textContent ?? '')
    .filter(body => body.includes(POST_MARKER))

export const dispatchPostData = (root: ParentNode = document) => {
  for (const body of collectPostData(root))
    document.dispatchEvent(
      new CustomEvent(ThreadsEvent.Response, { detail: { body } })
    )
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => dispatchPostData(), {
    once: true,
  })
} else {
  dispatchPostData()
}
