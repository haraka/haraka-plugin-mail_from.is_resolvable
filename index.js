import net from 'node:net'

import { DENY, DENYSOFT } from '@haraka/constants'
import DSN from '@haraka/dsn'
import * as net_utils from '@haraka/net-utils'

/**
 * @typedef {'address_literal' | 'implicit_mx' | 'mx_ip' | 'has_fwd_dns' | 'no_mx' | 'null_mx' | 'no_valid_mx'} Verdict
 */

const DEFAULT_BOGUS_IP = '^(?:0\\.0\\.0\\.0|255\\.255\\.255\\.255|127\\.)'
const DEFAULT_TIMEOUT_MS = 5000
// setTimeout fires at once for a longer delay
const MAX_TIMER_MS = 2 ** 31 - 1

/** @type {Record<string, 'deny' | 'defer' | 'no'>} */
const NO_MX_MODES = {
  deny: 'deny',
  true: 'deny',
  defer: 'defer',
  false: 'defer',
  no: 'no',
}

export function register() {
  this.load_ini()
  this.register_hook('mail', 'is_resolvable')
}

export function load_ini() {
  this.cfg = this.config.get(
    'mail_from.is_resolvable.ini',
    { booleans: ['-main.allow_mx_ip'] },
    () => this.load_ini(),
  )

  this.re_bogus_ip = this.load_bogus_ip(this.cfg.main.re_bogus_ip)

  const no_mx = String(this.cfg.reject?.no_mx ?? 'deny')
  if (Object.hasOwn(NO_MX_MODES, no_mx)) {
    this.reject_no_mx = NO_MX_MODES[no_mx]
  } else {
    this.logerror(`[reject] no_mx=${no_mx} is not deny, defer, or no`)
    this.reject_no_mx = 'deny'
  }

  this.dns_timeout_ms = this.load_timeout(this.cfg.main.timeout_ms)
}

/**
 * @param {string | undefined} source [main] re_bogus_ip
 * @returns {RegExp}
 */
export function load_bogus_ip(source) {
  try {
    return new RegExp(source || DEFAULT_BOGUS_IP)
  } catch (err) {
    this.logerror(`re_bogus_ip: ${err.message}`)
    return new RegExp(DEFAULT_BOGUS_IP)
  }
}

/**
 * @param {unknown} value [main] timeout_ms
 * @returns {number} milliseconds
 */
export function load_timeout(value) {
  if (value === undefined || value === '') return DEFAULT_TIMEOUT_MS
  const ms = Number(value)
  if (ms > 0 && ms <= MAX_TIMER_MS) return ms
  this.logerror(`timeout_ms=${value} is not between 1 and ${MAX_TIMER_MS}`)
  return DEFAULT_TIMEOUT_MS
}

/**
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {string} label
 * @returns {Promise<T>} rejects with code ETIMEOUT after ms
 */
function with_timeout(promise, ms, label) {
  /** @type {NodeJS.Timeout | undefined} */
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(
        Object.assign(new Error(`${label} timed out after ${ms}ms`), {
          code: 'ETIMEOUT',
        }),
      )
    }, ms)
  })
  return /** @type {Promise<T>} */ (Promise.race([promise, timeout])).finally(
    () => clearTimeout(timer),
  )
}

/**
 * @param {string | undefined} ip
 * @returns {boolean} whether ip is an address mail could be sent from
 */
export function is_usable_ip(ip) {
  if (net.isIPv4(ip ?? '')) return !this.re_bogus_ip.test(ip)
  if (net.isIPv6(ip ?? '')) return !net_utils.ipv6_bogus(ip)
  return false
}

/**
 * @param {string} domain
 * @returns {Promise<Array<{ exchange: string, priority: number }>>} empty when the domain has no MX
 */
async function lookup_mx(domain) {
  try {
    return await net_utils.getDnsResolver().resolveMx(domain)
  } catch (err) {
    if (err.code === 'ENODATA' || err.code === 'ENOTFOUND') return []
    throw err
  }
}

/**
 * @param {string} domain a domain or an address literal, such as [192.0.2.1]
 * @param {any} [connection] for debug logging
 * @returns {Promise<Verdict>}
 * @throws a temporary DNS error, or one with code ETIMEOUT when a lookup outlasts timeout_ms
 */
export async function check_domain(domain, connection) {
  const literal = /^\[(?:ipv6:)?(.+)\]$/i.exec(domain)
  if (literal) {
    return this.is_usable_ip(literal[1]) ? 'address_literal' : 'no_valid_mx'
  }

  const ms = this.dns_timeout_ms
  const mxes = await with_timeout(lookup_mx(domain), ms, 'MX lookup')
  connection?.logdebug(this, `${domain}: MX => ${JSON.stringify(mxes)}`)

  // RFC 5321 §5.1: without an MX, the domain's own address is the implicit MX
  if (!mxes.length) {
    const implicit = await with_timeout(
      net_utils.get_implicit_mx(domain),
      ms,
      'A/AAAA lookup',
    )
    return implicit.some((mx) => this.is_usable_ip(mx.exchange))
      ? 'implicit_mx'
      : 'no_mx'
  }

  // RFC 7505
  const [first] = mxes
  if (mxes.length === 1 && first.priority === 0 && first.exchange === '') {
    return 'null_mx'
  }

  if (
    this.cfg.main.allow_mx_ip &&
    mxes.some((mx) => net.isIP(mx.exchange) && this.is_usable_ip(mx.exchange))
  ) {
    return 'mx_ip'
  }

  const hostnames = mxes
    .map((mx) => mx.exchange)
    .filter((exchange) => exchange && !net.isIP(exchange))
  if (!hostnames.length) return 'no_valid_mx'

  const settled = await with_timeout(
    Promise.allSettled(hostnames.map((h) => net_utils.get_implicit_mx(h))),
    ms,
    'MX-host resolution',
  )
  connection?.logdebug(this, `resolved MX => ${JSON.stringify(settled)}`)

  const usable = settled.some(
    (s) =>
      s.status === 'fulfilled' &&
      s.value.some((mx) => this.is_usable_ip(mx.exchange)),
  )
  if (usable) return 'has_fwd_dns'

  // get_implicit_mx only rejects on a temporary error
  const failed = settled.find((s) => s.status === 'rejected')
  if (failed) throw failed.reason
  return 'no_valid_mx'
}

/**
 * @param {(code?: number, msg?: string | object) => void} next
 * @param {any} connection
 * @param {[{ host?: string | null }]} params the MAIL FROM address
 */
export async function is_resolvable(next, connection, params) {
  const domain = params[0]?.host
  const { results } = connection.transaction

  if (!domain) {
    results.add(this, { skip: 'null host' })
    return next()
  }

  connection.logdebug(this, `resolving MX for domain ${domain}`)

  /** @type {Verdict} */
  let verdict
  try {
    verdict = await this.check_domain(domain, connection)
  } catch (err) {
    results.add(this, { err: err.message })
    if (!err.code) {
      connection.logerror(this, err.stack)
      return next(DENYSOFT, 'Temporary failure checking your FROM address')
    }
    return next(DENYSOFT, `Temp. resolver error (${err.code})`)
  }

  switch (verdict) {
    case 'address_literal':
    case 'implicit_mx':
    case 'mx_ip':
    case 'has_fwd_dns':
      results.add(this, { pass: verdict, emit: true })
      return next()
    case 'null_mx':
      results.add(this, { fail: 'null_mx', emit: true })
      if (this.reject_no_mx === 'no') return next()
      return next(
        DENY,
        DSN.sec_null_mx_sender(`Null MX: ${domain} does not send mail`),
      )
  }

  results.add(this, { fail: 'has_fwd_dns', emit: true })
  if (this.reject_no_mx === 'no') return next()
  next(
    this.reject_no_mx === 'deny' ? DENY : DENYSOFT,
    verdict === 'no_mx'
      ? 'No MX for your FROM address'
      : 'No valid MX for your FROM address',
  )
}
