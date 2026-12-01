/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import Platform from '#enums/platform'
import type { IDBMirgration } from '#libs/idb/base'
import type { DownloadDBSchema } from '../schema'

/**
 * Adds the `platform` field and the `byPlatform` index to `history`.
 * Every history item written before v4 came from X.
 *
 * `record` and `hashtag` need no data migration:
 * X ids stay unprefixed, and only new non-X entries use the prefixed key.
 */
const migrate: IDBMirgration<DownloadDBSchema> = async (
  _database,
  _oldVersion,
  _newVersion,
  transaction
) => {
  const historyStore = transaction.objectStore('history')
  historyStore.createIndex('byPlatform', 'platform')

  let cursor = await historyStore.openCursor()
  while (cursor) {
    if (cursor.value.platform === undefined) {
      await cursor.update({ ...cursor.value, platform: Platform.X })
    }
    cursor = await cursor.continue()
  }
}

export default migrate
