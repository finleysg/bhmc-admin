# Admin access uses Event Admin and Club Admin groups, with superusers passing every check

Status: accepted

Today the admin app admits only superusers, but the API's `@Admin()` check admits anyone with Django's staff flag. The two disagree. We replace both with two Django auth groups, **Event Admin** and **Club Admin** (ADR 0001 keeps roles in Django). Django's `/auth/users/me/` already returns a user's groups, so the API reads them from the token check it already makes. The API enforces a role on every admin endpoint. The admin app admits anyone who holds either role. Superusers pass every role check, so nobody is locked out while the groups are being filled. Both groups start empty, and members are added through club player management.

| Role        | Covers                                                                                                                                                                  |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Event Admin | Events, sessions, fees, Golf Genius, event player management and registration admin, event reports (including finance), readiness, roll-forward, registration inspector |
| Club Admin  | Membership and club players, documents, photos, announcements, club content and records, membership reports, Settings                                                   |
| Board       | The Document Library ([ADR 0007](0007-document-library.md)). Board members who also hold Document Admin are its document admins.                                        |
| Payouts     | Event payouts only: seeing them, and marking credit posted and cash delivered. Event Admin covers this too.                                                             |
| Starter     | Check-in only (`/check-in`): who owes a fee at the tee, and recording or undoing cash taken there. Event Admin covers this too.                                         |

## Consequences

- The staff flag no longer grants API access. The public site calls no staff-only endpoints, so it is unaffected.
- The existing "Tournament Admin" and "Paul Helpers" groups are left alone. Only Django admin's own permissions use them.
- Read-only lookups that Club Admin screens depend on allow either role: events by season, the season registration event, and player search. A new Club Admin screen that reads an Event Admin endpoint needs the same exception, covered by the roles integration test.
- Group names are matched exactly. Renaming a group in Django admin revokes the role.
- Board was added later, for the Document Library. It grants nothing else in the admin, nor MCP access. Club Admin does not imply library access: a Club Admin who is not on the board doesn't see the library.
- Only superusers grant or revoke roles (`/players/:id/roles`, `@Superuser()`). Other admins don't see the roles card on a player.
- Payouts was added for the pro shop liaison and the treasurer, so they don't need Event Admin. Its pages are under `/payouts` in the admin, apart from the event pages, which read endpoints it can't use. An admin can hold several roles and gets all they allow.
- Holding a role sends no alert emails. Event Admins and Payouts holders opt in to the alerts for their role, and superusers to any, on their own Email Alerts page.
