# Security review

## Authentication

1. Register or log in; the password is compared with a bcrypt hash (cost 10).
2. The server creates a random 256-bit token, stores only its SHA-256 hash with a 7-day expiry, and sends the
   token in an `httpOnly`, `SameSite=Lax` cookie (`Secure` when `COOKIE_SECURE=true`).
3. Every API call resolves the cookie to a user. Logout deletes the session.

## Authorization

| Action                   | citizen  | staff               | admin                   |
| ------------------------ | -------- | ------------------- | ----------------------- |
| Create a request         | yes      | yes                 | yes                     |
| Read and comment         | own only | all                 | all                     |
| Take a free request      | no       | yes                 | assigns anyone on staff |
| Change status            | no       | if assigned to them | yes                     |
| Summary                  | no       | yes                 | yes                     |
| Categories, users, roles | no       | no                  | yes                     |

Checks are made on the server; hiding buttons in the client is only convenience.

## OWASP Top 10 (2021)

| Risk                        | Measure                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| A01 Broken access control   | Role middleware, ownership check returning 404, tests for both                              |
| A02 Cryptographic failures  | bcrypt, hashed session tokens, HTTPS expected in deployment                                 |
| A03 Injection               | Parameterized queries only; `LIKE` wildcards escaped; React escapes output; CSP from Helmet |
| A04 Insecure design         | Explicit status flow, row locks, audit trail in `status_events`                             |
| A05 Misconfiguration        | Helmet headers, no stack traces in responses, secrets from environment                      |
| A06 Vulnerable components   | Lock file, `npm audit` in CI                                                                |
| A07 Authentication failures | Rate limit on register and login, same message for unknown email and wrong password         |
| A08 Integrity failures      | `npm ci` from the lock file                                                                 |
| A09 Logging and monitoring  | Server errors are logged; no alerting (limitation)                                          |
| A10 SSRF                    | The server makes no outbound requests                                                       |

## CSRF and CORS

No CORS headers are sent, so other origins cannot read the API. Writes are protected by `SameSite=Lax` and by
rejecting requests whose `Origin` host differs from the server's host.

## Uploads

2 MB limit, one file, type decided by the file's first bytes (JPEG, PNG, WebP), served with `nosniff` and only
to users who may read the request.

## Remaining risks

No email verification, no account lockout beyond the per-IP rate limit, no alerting, and demo credentials are
public when seeding is on. Images are not re-encoded, so metadata such as GPS position stays in the photo.
