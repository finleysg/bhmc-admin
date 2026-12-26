# The API owns sign-in, on Django's auth tables

Status: accepted. Replaces the auth half of [ADR 0001](0001-django-retains-schema-and-auth.md).

Every authenticated request was validated by calling Django, and login, logout, sign-up, activation, and passwords were Django (Djoser) endpoints. That makes sign-in the first thing to move in the [Django retirement](../django-retirement-plan.md): the API can't outlive Django while it asks Django who the user is.

The API now does all of it (`AccountsService`, `src/auth`), on Django's existing tables:

- **Same users and passwords.** Passwords stay in `auth_user.password` in Django's `pbkdf2_sha256` format, so nobody resets theirs. A hash with fewer iterations than Django 5.2's default is replaced at the next sign-in, as Django did. Another hash format never matches; that user has to reset their password.
- **Same tokens.** The `access_token` cookie still holds the user's row in `authtoken_token`. Signed-in browsers stay signed in, and Django accepts tokens the API issues, which the public site needs until its reads leave Django. As before, a user has one token: signing out signs out every device.
- **A new password signs out every other device.** Django left them signed in. After a reset the user signs in again; after a change, the browser that made it gets a new token.
- **Same paths and bodies** as Django's `/auth/…`, so the sites changed only which server their `/api/auth` routes call, and moving back means redeploying them.
- **Emailed links** (activation, password reset) carry an HMAC keyed with `OAUTH_SECRET` over the user, password hash, and last sign-in. Nothing is stored. They last three days, and end when the user signs in or changes the password. A link works only for its own purpose.
- **Guessing is limited**: five failed sign-ins per email and visitor IP in 15 minutes, counted together with the MCP sign-in page (ADR 0006). Counting by email alone would let anyone keep a member from signing in. Django had no limit.
- **Sign-up and password reset requests are limited** to five an hour each per IP, like the contact form, because they send email. The sites' `/api/auth` routes forward the visitor's IP for both limits.

## Considered

A new session design (hashed tokens, one per device) would be better than a shared, unhashed token, but Django couldn't read it, so every public page would have to leave Django in the same release. It can replace `authtoken_token` once Django is gone.

## Consequences

- The API no longer calls Django. Only the public site does.
- `OAUTH_SECRET` is now required for sign-up and password resets, not only for MCP.
- Links Django emailed before the switch don't work after it.
- Django keeps its own `/auth` endpoints, and the Django admin its own sign-in, until Django is shut down.
