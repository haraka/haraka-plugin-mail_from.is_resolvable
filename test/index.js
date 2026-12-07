import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'

import { DENY, DENYSOFT } from '@haraka/constants'
import { Address } from '@haraka/email-address'
import * as net_utils from '@haraka/net-utils'
import {
  dns as fakeDns,
  makeConnection,
  makePlugin,
} from '@haraka/test-fixtures'

// The first block uses real DNS and stable, well-known domains:
//   gmail.com           - MX hostnames that resolve (A + AAAA)
//   www.google.com      - no MX, but A/AAAA records (implicit MX is an IP)
//   nonexistent.invalid - reserved TLD (RFC 6761), never resolves
// The others run against a local DNS server.

let plugin, connection, txn, logged

const setUp = () => {
  plugin = makePlugin('mail_from.is_resolvable')
  logged = []
  plugin.logerror = (msg) => logged.push(msg)
  connection = makeConnection({ withTxn: true })
  txn = connection.transaction
}

const call = (from) =>
  new Promise((resolve) => {
    plugin.is_resolvable((...args) => resolve(args), connection, [
      from === undefined ? new Address('<>') : new Address(`<${from}>`),
    ])
  })

const withFakeDns = (zones) => {
  let server, restore
  before(async () => {
    server = await fakeDns.start(zones)
    restore = server.patch(net_utils)
  })
  after(async () => {
    net_utils.getDnsResolver().cancel()
    restore()
    await server.close()
  })
}

describe('register', () => {
  it('hooks mail', () => {
    const p = makePlugin('mail_from.is_resolvable')
    assert.deepEqual(p.hooks, { mail: ['is_resolvable'] })
    // Haraka also registers every hook_ method
    assert.deepEqual(
      Object.keys(p).filter((k) => k.startsWith('hook_')),
      [],
    )
  })
})

describe('is_resolvable', () => {
  beforeEach(setUp)

  it('skips the null sender', async () => {
    assert.deepEqual(await call(), [])
    assert.ok(txn.results.has(plugin, 'skip', 'null host'))
  })

  it('DENY - no MX', async () => {
    const args = await call('test@nonexistent.invalid')
    assert.deepEqual(args, [DENY, 'No MX for your FROM address'])
    assert.ok(txn.results.has(plugin, 'fail', 'has_fwd_dns'))
  })

  it('DENYSOFT - no MX, no_mx=defer', async () => {
    plugin.reject_no_mx = 'defer'
    const args = await call('test@nonexistent.invalid')
    assert.deepEqual(args, [DENYSOFT, 'No MX for your FROM address'])
  })

  it('passes no MX with no_mx=no, and records the failure', async () => {
    plugin.reject_no_mx = 'no'
    assert.deepEqual(await call('test@nonexistent.invalid'), [])
    assert.ok(txn.results.has(plugin, 'fail', 'has_fwd_dns'))
  })

  it('passes an implicit MX (RFC 5321 §5.1)', async () => {
    assert.deepEqual(await call('test@www.google.com'), [])
    assert.ok(txn.results.has(plugin, 'pass', 'implicit_mx'))
  })

  it('passes an MX hostname that resolves', async () => {
    assert.deepEqual(await call('test@gmail.com'), [])
    assert.ok(txn.results.has(plugin, 'pass', 'has_fwd_dns'))
  })
})

describe('is_resolvable, resolver errors', () => {
  beforeEach(setUp)
  withFakeDns({
    'servfail.example': { rcode: 'SERVFAIL' },
    'refused.example': { rcode: 'REFUSED' },
    'gone.example': { drop: true },
    'slow-mx.example': {
      mx: [{ preference: 10, exchange: 'mx.gone.example' }],
    },
    'mx.gone.example': { drop: true },
    'mx-servfail.example': {
      mx: [{ preference: 10, exchange: 'mx.servfail.example' }],
    },
    'mx.servfail.example': { rcode: 'SERVFAIL' },
  })

  for (const [domain, code] of [
    ['servfail.example', 'ESERVFAIL'],
    ['refused.example', 'EREFUSED'],
  ]) {
    it(`DENYSOFT - ${code} looking up the MX`, async () => {
      const args = await call(`test@${domain}`)
      assert.deepEqual(args, [DENYSOFT, `Temp. resolver error (${code})`])
      assert.match(txn.results.get(plugin).err.join(), new RegExp(code))
    })
  }

  it('DENYSOFT - ESERVFAIL resolving the MX host', async () => {
    const args = await call('test@mx-servfail.example')
    assert.deepEqual(args, [DENYSOFT, 'Temp. resolver error (ESERVFAIL)'])
  })

  it('DENYSOFT - an error that is not from DNS, and logs it', async () => {
    const errors = []
    connection.logerror = (_, msg) => errors.push(msg)
    plugin.check_domain = async () => {
      throw new TypeError('oops')
    }
    const args = await call('test@example.com')
    assert.deepEqual(args, [
      DENYSOFT,
      'Temporary failure checking your FROM address',
    ])
    assert.ok(errors.some((e) => /^TypeError: oops\n/.test(e)))
  })

  for (const [domain, label] of [
    ['gone.example', 'MX lookup'],
    ['slow-mx.example', 'MX-host resolution'],
  ]) {
    it(`DENYSOFT - ${label} outlasts timeout_ms`, async () => {
      plugin.dns_timeout_ms = 25
      const start = Date.now()
      const args = await call(`test@${domain}`)
      assert.deepEqual(args, [DENYSOFT, 'Temp. resolver error (ETIMEOUT)'])
      assert.match(
        txn.results.get(plugin).err.join(),
        new RegExp(`${label} timed out after 25ms`),
      )
      assert.ok(Date.now() - start < 500)
    })
  }
})

describe('is_resolvable, local zones', () => {
  beforeEach(setUp)
  withFakeDns({
    'null-mx.example': { mx: [{ preference: 0, exchange: '' }] },
    'bogus.example': { mx: [{ preference: 10, exchange: 'mx.bogus.example' }] },
    'mx.bogus.example': { a: ['127.0.0.1'] },
    'ipmx.example': { mx: [{ preference: 10, exchange: '127.0.0.2' }] },
    'v6.example': { mx: [{ preference: 10, exchange: 'mx.v6.example' }] },
    'mx.v6.example': { aaaa: ['2001:4860:4860::8888'] },
    'a-only.example': { a: ['192.0.2.1'] },
    'a-bogus.example': { a: ['127.0.0.1'] },
    'ipmx-ok.example': { mx: [{ preference: 10, exchange: '192.0.2.7' }] },
  })

  it('passes a domain with an A record and no MX (RFC 5321 §5.1)', async () => {
    assert.deepEqual(await call('test@a-only.example'), [])
    assert.ok(txn.results.has(plugin, 'pass', 'implicit_mx'))
  })

  it('DENY - no MX, and only a bogus A record', async () => {
    const args = await call('test@a-bogus.example')
    assert.deepEqual(args, [DENY, 'No MX for your FROM address'])
  })

  it('DENY - an MX that is an IP address, without allow_mx_ip', async () => {
    const args = await call('test@ipmx-ok.example')
    assert.deepEqual(args, [DENY, 'No valid MX for your FROM address'])
  })

  it('passes an MX that is an IP address, with allow_mx_ip', async () => {
    plugin.cfg.main.allow_mx_ip = true
    assert.deepEqual(await call('test@ipmx-ok.example'), [])
    assert.ok(txn.results.has(plugin, 'pass', 'mx_ip'))
  })

  it('DENY - null MX (RFC 7505), with a DSN', async () => {
    const [rc, dsn] = await call('test@null-mx.example')
    assert.equal(rc, DENY)
    assert.match(dsn.reply, /null-mx\.example/)
    assert.ok(txn.results.has(plugin, 'fail', 'null_mx'))
  })

  it('passes a null MX with no_mx=no, and records the failure', async () => {
    plugin.reject_no_mx = 'no'
    assert.deepEqual(await call('test@null-mx.example'), [])
    assert.ok(txn.results.has(plugin, 'fail', 'null_mx'))
  })

  it('DENY - MX host resolves only to bogus IPs', async () => {
    const args = await call('test@bogus.example')
    assert.deepEqual(args, [DENY, 'No valid MX for your FROM address'])
    assert.ok(txn.results.has(plugin, 'fail', 'has_fwd_dns'))
  })

  it('DENY - allow_mx_ip, but every MX is a bogus IP', async () => {
    plugin.cfg.main.allow_mx_ip = true
    const args = await call('test@ipmx.example')
    assert.deepEqual(args, [DENY, 'No valid MX for your FROM address'])
  })

  it('passes an MX host with only an IPv6 address', async () => {
    assert.deepEqual(await call('test@v6.example'), [])
    assert.ok(txn.results.has(plugin, 'pass', 'has_fwd_dns'))
  })
})

describe('is_resolvable, address literals', () => {
  beforeEach(setUp)

  for (const from of ['test@[192.0.2.1]', 'test@[IPv6:2001:4860:4860::8888]']) {
    it(`passes ${from} without a DNS lookup`, async () => {
      assert.deepEqual(await call(from), [])
      assert.ok(txn.results.has(plugin, 'pass', 'address_literal'))
    })
  }

  it('DENY - a bogus address literal', async () => {
    const args = await call('test@[127.0.0.1]')
    assert.deepEqual(args, [DENY, 'No valid MX for your FROM address'])
  })
})

describe('is_usable_ip', () => {
  beforeEach(setUp)

  it('refuses bogus, malformed, and missing addresses', () => {
    for (const ip of ['192.0.2.1', '2001:4860:4860::8888']) {
      assert.ok(plugin.is_usable_ip(ip), ip)
    }
    for (const ip of [
      '127.0.0.1',
      '0.0.0.0',
      '::1',
      'mx.example',
      '',
      undefined,
    ]) {
      assert.ok(!plugin.is_usable_ip(ip), ip)
    }
  })
})

describe('load_ini', () => {
  beforeEach(setUp)

  const load = (cfg) => {
    plugin.config.get = () => cfg
    plugin.load_ini()
  }

  it('reads the shipped config', () => {
    assert.equal(plugin.reject_no_mx, 'deny')
    assert.equal(plugin.dns_timeout_ms, 5000)
    assert.equal(plugin.cfg.main.allow_mx_ip, false)
    assert.ok(plugin.re_bogus_ip.test('127.0.0.1'))
    assert.deepEqual(logged, [])
  })

  for (const [no_mx, mode] of [
    ['deny', 'deny'],
    ['defer', 'defer'],
    ['false', 'defer'],
    ['no', 'no'],
  ]) {
    it(`no_mx=${no_mx} is ${mode}`, () => {
      load({ main: {}, reject: { no_mx } })
      assert.equal(plugin.reject_no_mx, mode)
      assert.deepEqual(logged, [])
    })
  }

  it('without a [reject] section, no_mx is deny', () => {
    load({ main: {} })
    assert.equal(plugin.reject_no_mx, 'deny')
    assert.deepEqual(logged, [])
  })

  for (const no_mx of ['reject', 'constructor']) {
    it(`logs no_mx=${no_mx} and denies`, () => {
      load({ main: {}, reject: { no_mx } })
      assert.equal(plugin.reject_no_mx, 'deny')
      assert.match(logged[0], /is not deny, defer, or no/)
    })
  }

  it('logs a re_bogus_ip that does not compile, and uses the default', () => {
    load({ main: { re_bogus_ip: '(' }, reject: {} })
    assert.ok(plugin.re_bogus_ip.test('127.0.0.1'))
    assert.match(logged[0], /^re_bogus_ip: /)
  })

  it('reads timeout_ms', () => {
    load({ main: { timeout_ms: '250' }, reject: {} })
    assert.equal(plugin.dns_timeout_ms, 250)
  })

  for (const timeout_ms of ['5s', '0', '-1', '9999999999']) {
    it(`logs timeout_ms=${timeout_ms}, and uses 5000`, () => {
      load({ main: { timeout_ms }, reject: {} })
      assert.equal(plugin.dns_timeout_ms, 5000)
      assert.match(logged[0], /is not between 1 and 2147483647/)
    })
  }

  it('reloads when the file changes', () => {
    let reload
    const get = plugin.config.get
    plugin.config.get = (name, opts, cb) => {
      reload = cb
      return get.call(plugin.config, name, opts)
    }
    plugin.load_ini()
    plugin.reject_no_mx = 'no'
    reload()
    assert.equal(plugin.reject_no_mx, 'deny')
  })
})
