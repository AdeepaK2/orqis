# Security

Orqis is an early alpha desktop application for a trusted local Windows account. There
is no long-term support policy yet; fixes target the current development version.

## Trust boundaries

- Keep the API bound to `127.0.0.1`. The client header and origin checks protect against
  browser cross-site requests; they do not authenticate users on a shared or public server.
- Folder guards, approvals and snapshots limit normal file tools. Python execution is
  a separate process, not an operating-system security sandbox. It runs with your account's access.
- Desktop and browser control can act on information in the active session. Review
  assistant approvals and pair only browser extensions you trust.
- Local state can contain conversations, paths and documents. Remove private information
  from diagnostic logs before sharing them.

## Report a vulnerability

Use **Security → Report a vulnerability** on the
[GitHub repository](https://github.com/AdeepaK2/orquis/security) when private reporting is enabled.
If that option is unavailable, open an issue requesting a private reporting channel and
omit the vulnerability details until a maintainer provides one.

In the private report, include the affected commit/version, prerequisites, impact and a
minimal reproduction. Do not include credentials or personal documents. Give maintainers
time to investigate before publishing exploit details.
