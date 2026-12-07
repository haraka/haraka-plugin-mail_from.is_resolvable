import * as plugin from 'haraka-plugin-mail_from.is_resolvable'

const hooks: Array<(...args: any[]) => unknown> = [
  plugin.register,
  plugin.is_resolvable,
]

const usable: boolean = plugin.is_usable_ip.call(
  { re_bogus_ip: /^127\./ },
  '192.0.2.1',
)

const verdict: Promise<
  import('haraka-plugin-mail_from.is_resolvable').Verdict
> = plugin.check_domain.call({}, 'example.com')

// @ts-expect-error an IP is a string
plugin.is_usable_ip.call({ re_bogus_ip: /^127\./ }, 127)

export { hooks, usable, verdict }
