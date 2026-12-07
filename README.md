# haraka-plugin-mail_from.is_resolvable

[![Test][ci-img]][ci-url] [![Cover][cov-img]][cov-url] [![Qlty][qlty-img]][qlty-url]

This plugin checks that the domain used in MAIL FROM is reachable via DNS. A domain passes when:

1. It publishes an MX record that resolves to at least one non-bogus IP (IPv4 or IPv6), **or**
2. It has no MX record but has a non-bogus A/AAAA record (RFC 5321 §5.1 implicit MX), **or**
3. It is an address literal, such as `[192.0.2.1]`, of a non-bogus IP. No DNS lookup is done.

"Non-bogus" means the address does not match the configured `re_bogus_ip` (IPv4) or `net_utils.ipv6_bogus` (IPv6). A domain whose MX targets resolve only to bogus addresses is treated the same as a domain with no MX (controlled by `[reject].no_mx`).

A Null MX record (RFC 7505: priority 0, exchange `""`) means the domain sends no mail. It is denied, with `no_mx=deny` or `no_mx=defer`, and let through with `no_mx=no`.

A temporary DNS error, or a lookup that outlasts `timeout_ms`, returns DENYSOFT so the sender retries.

The connection results record `pass` as `has_fwd_dns`, `implicit_mx`, `mx_ip`, or `address_literal`, and `fail` as `has_fwd_dns` or `null_mx`.

## Configuration

This plugin uses the INI-style file format and accepts the following options:

- `[main] allow_mx_ip=[true | false]`

  Allow MX records whose exchange is an IP address instead of a hostname. RFC 5321 doesn't allow it, but some MTAs do. Default `false`. It doesn't affect the implicit MX of a domain with no MX record.

- `[main] re_bogus_ip=<regex>`

  IPv4 regex matching addresses considered unusable. Default: `^(?:0\.0\.0\.0|255\.255\.255\.255|127\.)`. A regex that doesn't compile is logged, and the default is used.

- `[main] timeout_ms=<integer>`

  Maximum time (ms) to wait on each DNS step: the MX lookup, the A/AAAA lookup of a domain without MX, and resolving the MX hosts. Default `5000`. A value that isn't between 1 and 2147483647 is logged, and the default is used. The query itself runs on until the resolver's own timeout, set in `net-utils.ini` `[dns]`.

- `[reject] no_mx=[deny|defer|no]`

  Applies when the domain has no MX, no usable A/AAAA fallback, or all of its MX targets resolve only to bogus IPs. "deny" returns DENY and rejects the command. "defer" returns a DENYSOFT (TEMPFAIL) and the client will retry later. "no" allows the transaction to continue to the next plugin. Default `deny`; another value is logged and treated as `deny`.

<!-- leave these buried at the bottom of the document -->

[ci-img]: https://github.com/haraka/haraka-plugin-mail_from.is_resolvable/actions/workflows/ci.yml/badge.svg
[ci-url]: https://github.com/haraka/haraka-plugin-mail_from.is_resolvable/actions/workflows/ci.yml
[cov-img]: https://codecov.io/github/haraka/haraka-plugin-mail_from.is_resolvable/coverage.svg
[cov-url]: https://codecov.io/github/haraka/haraka-plugin-mail_from.is_resolvable
[qlty-img]: https://qlty.sh/gh/haraka/projects/haraka-plugin-mail_from.is_resolvable/maintainability.svg
[qlty-url]: https://qlty.sh/gh/haraka/projects/haraka-plugin-mail_from.is_resolvable
