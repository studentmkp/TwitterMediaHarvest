/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { BaseIDB, type IDBMirgration, createUpgradeHandler } from '../base'
import migrate1 from './migrations/version1'
import migrate2 from './migrations/version2'
import migrate3 from './migrations/version3'
import migrate4 from './migrations/version4'
import migrate5 from './migrations/version5'
import type { DownloadDBSchema, DownloadDBVersion } from './schema'

export class DownloadIDB extends BaseIDB<DownloadDBSchema, DownloadDBVersion> {
  databaseName = 'download'
}

const migrations: Map<
  DownloadDBVersion,
  IDBMirgration<DownloadDBSchema>
> = new Map([
  [1, migrate1],
  [2, migrate2],
  [3, migrate3],
  [4, migrate4],
  [5, migrate5],
])

export const downloadIDB = new DownloadIDB(5).onUpgrade(
  createUpgradeHandler(migrations)
)
