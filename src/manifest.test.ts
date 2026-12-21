/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import fs from 'node:fs'
import path from 'node:path'

type ManifestFile = {
  manifest_version: number
  permissions?: string[]
  host_permissions?: string[]
  content_security_policy?: string | { extension_pages?: string }
}

const getExtensionCsp = (manifest: ManifestFile): string => {
  if (typeof manifest.content_security_policy === 'string') {
    return manifest.content_security_policy
  }
  return manifest.content_security_policy?.extension_pages ?? ''
}

const getCspDirectiveSources = (csp: string, directive: string): string[] => {
  const matched = csp
    .split(';')
    .map(part => part.trim())
    .find(part => part.startsWith(`${directive} `))
  if (!matched) return []
  return matched.split(/\s+/).slice(1)
}

describe('extension manifest CSP', () => {
  it.each([
    { file: 'manifest.json' },
    { file: 'manifest_firefox_v3.json' },
    { file: 'manifest_firefox.json' },
  ])(
    '$file allows fetching X media from https://*.twimg.com in connect-src',
    ({ file }) => {
      const manifest = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, file), 'utf-8')
      ) as ManifestFile

      const connectSources = getCspDirectiveSources(
        getExtensionCsp(manifest),
        'connect-src'
      )

      expect(connectSources).toContain('https://*.twimg.com')
    }
  )
})
