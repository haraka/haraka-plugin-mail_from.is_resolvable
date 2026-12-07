# Changelog

The format is based on [Keep a Changelog](https://keepachangelog.com/).

### Unreleased

### [2.0.0] - 2026-12-07

- change: ESM, requires Node 24; .d.ts from JSDoc
- change: register the mail hook in register(); the method is is_resolvable
- change: with allow_mx_ip, an MX that is an IP passes as mx_ip
- fix: a domain with an A record and no MX passes (RFC 5321 §5.1)
- fix: a DNS error resolving the MX hosts defers, not denies
- fix: an address literal is checked without a DNS lookup
- fix: a config without [reject] can't throw
- fix: log an invalid re_bogus_ip, timeout_ms, or no_mx
- fix: log an error that isn't from DNS, with its stack
- doc(README): passes, Null MX with no_mx=no, results, timeouts
- dep: @haraka/constants 2, @haraka/dsn 2.1, @haraka/net-utils 2.1
- dep: @haraka/test-fixtures 2
- test: refactored against test-fixtures 1.7.0
- test: a local DNS server replaces the net-utils stubs

### [1.3.0] - 2026-05-17

- dep: address-rfc2821 -> @haraka/email-address
- feat: use null MX DSN
- feat: `[main] timeout_ms` caps each DNS call (default 5000ms)
- doc(README): describe the full check — MX + reachability check + RFC 5321 A/AAAA fallback + RFC 7505 Null MX
- test: replace sinon with test/fixtures/dns

### [1.2.0] - 2026-04-30

- changed [reject]no_mx to allow invalid MX record

### [1.1.0] - 2025-06-15

- config: remove attempted (but dysfunctional) reject_no_mx code, fixes #5
- doc(README): booleans are true/false, not binary
- doc(README): removed timeout setting, #4
- doc(README): update to reflect [reject]no_mx setting, #4
- chore: bump dep versions

### [1.0.3] - 2025-01-30

- fixed issue with promises
- remove redundant time out
- added several new tests

### [1.0.2] - 2025-01-29

- style(prettier) & lint

## 1.0.1 - 2025-01-29

- import from haraka/Haraka

[1.0.1]: https://github.com/haraka/haraka-plugin-mail_from.is_resolvable/releases/tag/v1.0.1
[1.0.2]: https://github.com/haraka/haraka-plugin-mail_from.is_resolvable/releases/tag/v1.0.2
[1.0.3]: https://github.com/haraka/haraka-plugin-mail_from.is_resolvable/releases/tag/v1.0.3
[1.1.0]: https://github.com/haraka/haraka-plugin-mail_from.is_resolvable/releases/tag/v1.1.0
[1.2.0]: https://github.com/haraka/haraka-plugin-mail_from.is_resolvable/releases/tag/v1.2.0
[1.3.0]: https://github.com/haraka/haraka-plugin-mail_from.is_resolvable/releases/tag/v1.3.0
[2.0.0]: https://github.com/haraka/haraka-plugin-mail_from.is_resolvable/releases/tag/v2.0.0
