# Django Retirement Plan

Complete as of 2026-12-27: Django is off and removed, and its unused tables are deleted. Kept as a record.

Goal: turn off `bhmc-backend`. The [admin modernization](admin-modernization-plan.md) replaced Django admin; this plan moves what still runs in Django. Each stage is released on its own and leaves the sites working.

| Stage | What                                          | Depends on    | Status   |
| ----- | --------------------------------------------- | ------------- | -------- |
| 1     | Sign-in and accounts                          |               | Released |
| 2     | Photo sizes                                   |               | Released |
| 3     | The public site's reads, profile, and friends | 2, for photos | Released |
| 4     | Take Django off the internet                  | 1, 3, 6       | Done     |
| 5     | Schema migrations                             |               | Released |
| 6     | Records only editable in Django admin         |               | Released |
| 7     | Shut down                                     | 4, 5          | Done     |

Stages 2, 5, and 6 don't depend on stage 1 and can be done alongside it.

## 1. Sign-in and accounts

The API validates tokens itself and serves login, logout, sign-up, activation, password reset, and password change, on Django's tables ([ADR 0009](adr/0009-api-owns-sign-in.md)). The admin site, public site, and CLI use it.

**Release:** no migration and no backend release. Deploy the API first, then the public and admin sites. Before deploying:

- `OAUTH_SECRET` and `WEBSITE_URL` must be set on the production API.
- `API_URL` on the production public and admin sites must be the API's internal CapRover address (`http://srv-captain--…`), not its public hostname. Through the public hostname the API would see the site's IP instead of the visitor's, and everyone would share one limit of five sign-ups an hour.
- Check for passwords the API can't verify: `SELECT SUBSTRING_INDEX(password, '$', 1) AS format, COUNT(*) FROM auth_user GROUP BY format`. Anyone not on `pbkdf2_sha256` will need a password reset.

Activation and reset links sent in the three days before the public site is deployed stop working. Someone who can't activate has no way to get a new link, so check for sign-ups from those days: `SELECT email, date_joined FROM auth_user WHERE is_active = 0 AND last_login IS NULL ORDER BY date_joined DESC`.

**Rolling back:** redeploy the previous admin and public sites, then the API. Tokens and passwords work in both.

## 2. Photo sizes

The API makes the mobile (900 px) and web (1600 px) sizes at upload, under `photos/renditions/` in the media bucket. Django keeps making its own copies until the public site stops reading photos from it.

**Release:** no migration and no backend release. Deploy the API, then make the sizes for existing photos by running `node dist/photos/scripts/backfill-renditions.js` in its container (add `--dry-run` to see what it would do). Done on 2026-12-25 for all 279 photos.

## 3. The public site's reads, profile, and friends

Add public versions of the reads to the API and switch the site to them, in three releases:

1. **Club content:** news, page content, documents, club documents, policies, aces, board, champions, low scores, Dam Cup.
2. **Events:** events and calendar, tee sheets, registrations, pairings.
3. **Members and photos:** results, points, scores, player profiles, saving a profile, friends, the gallery. The public site then no longer calls Django.

The API serves these under `/public` (`src/public-content`, `src/public-events`), with Django's filters and bodies, so each page only changes where it reads from. What belongs to the signed-in member (their registration, events, and tee times) is found from their token instead of a player id in the address. A member's own pages are under `/member` (`src/members`). **Release:** the API first, then the public site.

Player details in public responses are names only; contact details and birth dates need a signed-in member. "Top points" follows the live procedures, which read `events_tournamentpoints` (the copies that were in `backend/sql` were older and read `damcup_seasonlongpoints`). Three stored procedures go with this stage: `GetFriends`, `TopGrossPoints`, and `TopNetPoints`.

## 4. Take Django off the internet

Once no site calls it, stop serving `backend.bhmc.org` publicly. With stage 5 released, it then has nothing left to do. This closes every remaining Django endpoint at once. Check its access log for other callers first.

## 5. Schema migrations

The API has its own migrations (Drizzle Kit), starting from a baseline of Django's schema, and its container applies them when it starts ([ADR 0010](adr/0010-api-owns-schema-migrations.md)). The baseline was compared with production. The integration tests build their database from it. No table is added through Django any more.

**Release:** API only. The first start creates `__drizzle_migrations` and records the baseline as applied; it changes no other table.

## 6. Records only editable in Django admin

Courses get a screen on the admin site (Events, then Courses): add or rename a course, and set its color and its tees' colors.

Nothing else needs one. Holes, pars, tees, rounds, tournaments, pairings, and scorecards come from Golf Genius, and no current page uses year-end handicaps or season long points.

**Release:** the API first, then the admin site.

## 7. Shut down

In the repository (merge once Django is off):

- Remove `backend/`, the `backend-v` pipeline, and the local `backend` service. The SQL queries kept from `backend/sql` are in `scripts/sql`.
- Rename what was called Django: `DjangoUser` is `AuthUser`, `DjangoAuthService` is `AuthUserService`, and `lib/django-auth.ts` is `lib/auth.ts`.

On the server and GitHub:

- Remove the `bhmc-backend` CapRover app and its hostname, `DJANGO_API_URL` from the sites' settings, and the `NEXT_PUBLIC_DJANGO_URL` and `CAPROVER_BACKEND_APP` variables and `CAPROVER_BACKEND_TOKEN` secret on GitHub.
- Keep the `bhmc` bucket: it holds the documents and photos.

Last, drop the unused tables (Django's own, `historical*`, retired features) with the API's migration `0002_drop_unused_tables`. Back up the database before that release: Django can't be turned back on after it.

## Not checked

Scheduled jobs on the live server, and whether the older `bhmc` and `bhmc-api` repositories still call Django.
