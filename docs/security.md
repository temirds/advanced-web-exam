# Security review

## Authentication

1. Register or log in; the password is compared with a bcrypt hash (cost 10). A new password needs 10+
   characters, both letter cases and a digit, must not contain a common word or the email name, and is at most
   72 bytes because bcrypt ignores the rest. The email domain is checked in DNS (MX, or an address record); if DNS
   itself fails the address is accepted.
2. The server creates a random 256-bit token, stores only its SHA-256 hash, and sends the token in an
   `httpOnly`, `SameSite=Lax` cookie (`Secure` when `COOKIE_SECURE=true`). A new sign-in replaces the old session.
3. **Idle limit:** a session ends after `SESSION_IDLE_SECONDS` without an action of the person (60 by default,
   for demonstration; about 900 suits daily use). It also ends after 8 hours however active it is, and at logout.
4. Only write requests count as actions. Page loads and live refetches do not, so an unattended screen cannot
   keep itself signed in. The client reports use of the page with `POST /api/auth/activity`, warns 20 seconds
   before the limit (WCAG 2.2.1) and leaves the page when the server has ended the session.
5. The live event stream re-reads the session before every message, so expiry, logout and role changes apply to it.
6. API responses are sent with `Cache-Control: no-store`.

This is a server session, not a JWT: there is no self-contained token that stays valid after it is revoked.

## Authorization

| Action                      | citizen  | staff               | admin                   |
| --------------------------- | -------- | ------------------- | ----------------------- |
| Create a request            | yes      | yes                 | yes                     |
| Read and comment            | own only | all                 | all                     |
| Take a free request         | no       | yes                 | assigns anyone on staff |
| Change status               | no       | if assigned to them | yes                     |
| Reopen own resolved request | yes      | if assigned to them | yes                     |
| Summary                     | no       | yes                 | yes                     |
| Categories, users, roles    | no       | no                  | yes                     |

Checks are made on the server; hiding buttons in the client is only convenience.

## OWASP Top 10 (2021)

| Risk                        | Measure                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------ |
| A01 Broken access control   | Role middleware, ownership check returning 404, tests for both                                         |
| A02 Cryptographic failures  | bcrypt, hashed session tokens, HTTPS expected in deployment                                            |
| A03 Injection               | Parameterized queries only; `LIKE` wildcards escaped; React escapes output; CSP from Helmet            |
| A04 Insecure design         | Explicit status flow, row locks, audit trail in `status_events`                                        |
| A05 Misconfiguration        | Helmet headers, no stack traces in responses, secrets from environment                                 |
| A06 Vulnerable components   | Lock file, `npm audit` in CI                                                                           |
| A07 Authentication failures | Limits per address and per account; login answers and times alike for unknown email and wrong password |
| A08 Integrity failures      | `npm ci` from the lock file                                                                            |
| A09 Logging and monitoring  | Sign-ins, failures, limits and role changes are logged as JSON; no alerting                            |
| A10 SSRF                    | Only a DNS lookup of the email domain at registration; no URL from a user is fetched                   |

## CSRF and CORS

No CORS headers are sent, so other origins cannot read the API. Writes are protected by `SameSite=Lax` and by
rejecting requests whose `Origin` host differs from the server's host.

## Uploads

2 MB limit, one file, type decided by the file's first bytes (JPEG, PNG, WebP), served with `nosniff` and only
to users who may read the request. Images are decoded and re-encoded, which removes EXIF data including GPS
position, and a pixel limit guards against decompression bombs.

## Abuse limits

Login: 30 attempts per address and 10 failures per account in 15 minutes. Registration: 10 per address in 15
minutes. New requests: 10 per user per hour. Comments: 60 per user in 15 minutes. Live streams: 5 per user and
500 in total. The database role of the application is not a superuser. `X-Forwarded-For` is trusted only when `TRUST_PROXY` says so.

## Remaining risks

- Plain HTTP by default: use HTTPS and `COOKIE_SECURE=true` for anything public.
- Public registration: limits slow down but do not stop someone filling the database from many addresses.
- There is no way to disable an account or end all sessions of a user.
- Base images are pinned by tag, not by digest.
- Registration answers 409 for a taken email, which reveals that an account exists.
- The per-account limit lets an attacker lock a known account out for 15 minutes.
- Limits are held in memory and reset on restart.

- Mailboxes are not confirmed by letter, there is no alerting, and demo credentials are public when seeding is on.
