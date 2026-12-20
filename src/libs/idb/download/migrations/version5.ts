/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type { IDBMirgration } from '#libs/idb/base'
import type { DownloadDBSchema } from '../schema'

/**
 * Adds the `deliveryJob` object store for persisting end-to-end per-asset
 * download delivery state across MV3 service worker restarts.
 */
const migrate: IDBMirgration<DownloadDBSchema> = async database => {
  if (!database.objectStoreNames.contains('deliveryJob')) {
    const store = database.createObjectStore('deliveryJob', { keyPath: 'id' })
    store.createIndex('byStatus', 'status')
    store.createIndex('byPlatform', 'platform')
  }
}

export default migrate
