import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { describe, it } from 'node:test'

const require = createRequire(import.meta.url)

describe('package entry', () => {
  it('import() exposes the plugin', async () => {
    const plugin = await import('haraka-plugin-mail_from.is_resolvable')
    assert.equal(typeof plugin.register, 'function')
    assert.equal(typeof plugin.is_resolvable, 'function')
  })

  it('require() returns the same module, as plugin loaders do', async () => {
    const plugin = require('haraka-plugin-mail_from.is_resolvable')
    const esm = await import('haraka-plugin-mail_from.is_resolvable')
    assert.equal(plugin.is_resolvable, esm.is_resolvable)
  })

  it('rejects deep imports', async () => {
    await assert.rejects(
      import('haraka-plugin-mail_from.is_resolvable/config/mail_from.is_resolvable.ini'),
      {
        code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
      },
    )
  })
})
