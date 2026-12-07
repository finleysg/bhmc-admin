# bhmc CLI

A command-line client for the BHMC admin API, for agents acting on an operator's behalf ([admin modernization plan](../../docs/admin-modernization-plan.md)). It authenticates as the operator, and every change it makes is recorded in the audit history as coming from the CLI.

## Usage

```bash
pnpm -s bhmc login            # prompts for email and password; stores the token
pnpm -s bhmc whoami           # the logged-in user and their admin roles
pnpm -s bhmc logout           # revokes the token with Django and forgets it

pnpm -s bhmc readiness --event 742          # Ready to Open Registration findings for one event
pnpm -s bhmc readiness --season 2027        # red/yellow/green summary of every event in a season
pnpm -s bhmc readiness dismiss 742 fee-differs 3 [--apply]   # accept a warning (dry run without --apply)
pnpm -s bhmc readiness restore 742 fee-differs 3 [--apply]   # bring a dismissed warning back

# Pre-event preparation (Event Admin). Golf Genius jobs run in the background and print a run id;
# --wait follows them to the end.
pnpm -s bhmc prep 721 [--live]                  # the checklist and Ready to Play findings (--live: compare Golf Genius's tee sheet)
pnpm -s bhmc gg sync-event 721 [--apply]        # link the event to Golf Genius and sync its rounds and tournaments
pnpm -s bhmc gg roster 721                      # dry run: who would be added, updated, removed, and the planId
pnpm -s bhmc gg roster 721 --apply --plan <planId> [--wait]   # apply exactly that plan
pnpm -s bhmc gg teesheet 721 [--apply] [--wait] # import the tee sheet from Golf Genius
pnpm -s bhmc gg run <runId> [--wait]            # a job's status, progress, and result
pnpm -s bhmc documents post 721 ~/Documents/bhmc/Testing [--apply]   # post the tee sheet and flights PDFs: filed in the library, published

# Results and closeout (Event Admin). Wrong results are fixed in Golf Genius and imported again.
pnpm -s bhmc closeout 721                       # the imports that apply, each step's state and errors, and pending payouts
pnpm -s bhmc gg import 721 results [--apply] [--wait]   # scores, points, results (jobs), low-scores, or champions
pnpm -s bhmc close 721 [--apply]                # close after the challenge period: confirms pending payouts
pnpm -s bhmc results-pdf 721 [--out r.pdf] [--apply]   # the results PDF (weeknights): save it to look at, or post it
pnpm -s bhmc results 721                        # the imported results, a section per tournament
pnpm -s bhmc points 721                         # the points the event awarded
pnpm -s bhmc low-scores 2026                    # the season's low scores on each course
pnpm -s bhmc champions --season 2026 [--event 721]       # champions for a season or an event
pnpm -s bhmc season roll-forward --from 2026 [--to 2027] [--drop 720,715] [--date 667=2027-01-16] [--name 667="2027 Season Registration"] [--apply]
                                              # next season's events from 2026's (dry run lists each event's issues)
pnpm -s bhmc fees change --season 2027 --fee-type "Cart Fee" --from 14 --to 15 [--event-type N] [--apply]
                                              # every Cart Fee amount of $14 becomes $15 (events with registrations are left unchanged)
pnpm -s bhmc inspect registration --event 742 [--search smith] [--page 2]  # the event's registrations (paged), or a player's (name, GHIN, or email)
pnpm -s bhmc inspect registration 51234 --event 742              # one registration: slots, fees, payments, live Stripe check, change log

# Event player management (Event Admin). Changes are dry runs that show what would happen until --apply.
pnpm -s bhmc event-players 721 [--search lee]   # the event's players with their group (registration) and slot ids
pnpm -s bhmc group show 721 47433               # a group's start, notes, and slots with players and fees (refundable = paid through Stripe)
pnpm -s bhmc open-spots 721 --course 3 --players 2   # starts with room, each with its hole id and order
pnpm -s bhmc group drop 721 47433 --slots 142630 [--refund 113624] [--apply]   # drop players, refunding the given Stripe fees first
pnpm -s bhmc group move 721 47433 --slots 142629,142630 --hole 19 --order 5 [--apply]   # move to a start with room
pnpm -s bhmc group replace 721 47433 --slot 142630 --player 227 [--apply]   # put another player (see players find) in a slot
pnpm -s bhmc group notes 721 47433 --text "Needs a cart" [--apply]           # or --clear
pnpm -s bhmc swap 721 142630 142524 [--apply]   # swap the players of two slots in different groups

# Document library (Board role). Folders are ids, or "root" for the top level.
pnpm -s bhmc library folders                 # every folder you can see
pnpm -s bhmc library ls [folderId]           # a folder's subfolders and files
pnpm -s bhmc library file 12                 # one file: path, tags, versions
pnpm -s bhmc library text 12 [--offset 50000]   # extracted text, 50,000 characters at a time
pnpm -s bhmc library search "greens budget" [--tag minutes]
pnpm -s bhmc library url 12 [--version 2]    # a 5-minute download link
pnpm -s bhmc library tags
pnpm -s bhmc library tag 12 minutes 2026 [--apply]               # replace a file's tags
pnpm -s bhmc library file-update 12 [--name new.pdf] [--folder 4|root] [--apply]   # document admins
pnpm -s bhmc library mkdir 2027 [--parent 4] [--apply]           # document admins
pnpm -s bhmc library folder-update 4 [--name Minutes] [--parent root] [--apply]   # document admins
pnpm -s bhmc library move 12 13 14 --folder 4|root [--apply]      # document admins; all or none
pnpm -s bhmc library delete 12 13 [--apply]                       # document admins; each to Trash
pnpm -s bhmc library tag-files 12 13 [--add 2026 minutes] [--remove draft] [--apply]   # keeps other tags
pnpm -s bhmc library upload ./minutes.pdf [--folder 4] [--on-conflict version|keep-both] [--apply]
pnpm -s bhmc library add-version 12 ./minutes-v2.pdf [--apply]

# Club content (Club Admin; documents also Event Admin). Every list command takes
# --search, --page, and --page-size (25, 50, 100) and prints { items, total, page, pageSize }.
pnpm -s bhmc documents list [--event 12] [--season 2027] [--type R]
pnpm -s bhmc documents upload ./results.pdf --type R --season 2027 [--event 12] [--title "Results"] [--apply]
pnpm -s bhmc documents update 40 [--title ...] [--type O] [--season 2027] [--event 12|none] [--apply]
pnpm -s bhmc documents delete 40 [--apply]               # refused while a club document or announcement uses it
pnpm -s bhmc club-documents list                         # each code and the document filling it
pnpm -s bhmc club-documents set CUP 40 [--apply]         # fill or replace a code's document
pnpm -s bhmc club-documents update CUP [--name "Dam Cup Rules"] [--location ...] [--apply]
pnpm -s bhmc page-content list [--search membership]     # the text blocks on public pages
pnpm -s bhmc page-content show 19
pnpm -s bhmc page-content update 19 [--title ""] [--file ./membership.md] [--apply]
pnpm -s bhmc contact-messages list [--search join]       # newest first
pnpm -s bhmc contact-messages show 724
pnpm -s bhmc photos list [--season 2027] [--tag "Dam Cup"] [--search champions] [--page 2]
pnpm -s bhmc tags list                                   # photo tags and their uses
pnpm -s bhmc tags rename 7 "Season Opener" [--apply]
pnpm -s bhmc tags delete 7 [--apply]                     # unused tags only

# Club records (Club Admin). Updates change only the options given.
pnpm -s bhmc players find finley                         # player ids for the commands below
pnpm -s bhmc aces list [--season 2026] [--search finley]
pnpm -s bhmc aces add --season 2026 --hole "East 7" --player 12 [--date 2026-06-17] [--apply]
pnpm -s bhmc aces update 3 [--hole ...] [--date 2026-06-18|none] [--apply]
pnpm -s bhmc aces delete 3 [--apply]
pnpm -s bhmc board list
pnpm -s bhmc board add --player 12 --role Treasurer --term 2027 [--apply]
pnpm -s bhmc board update 5 [--role ...] [--term 2029] [--apply]
pnpm -s bhmc board remove 5 [--apply]
pnpm -s bhmc dam-cup list
pnpm -s bhmc dam-cup add --season 2026 --good 30.5 --bad 33.5 --site "Edinburgh USA" [--apply]
pnpm -s bhmc dam-cup update 14 [--good ...] [--bad ...] [--apply]
pnpm -s bhmc dam-cup delete 14 [--apply]
pnpm -s bhmc fee-types list                              # Event Admin
pnpm -s bhmc fee-types add --name "Deuce Pot" --code DP [--payout Credit] [--restriction None] [--apply]
pnpm -s bhmc fee-types update 22 [--name ...] [--restriction Members] [--apply]
pnpm -s bhmc fee-types delete 22 [--apply]               # unused fee types only
pnpm -s bhmc policies list [--type R]
pnpm -s bhmc policies show 4
pnpm -s bhmc policies add --type R --title "Out of bounds" --file ./ob.md [--apply]
pnpm -s bhmc policies update 4 [--title ...] [--file ./ob.md] [--apply]
pnpm -s bhmc policies delete 4 [--apply]
```

Use `-s` (silent) so pnpm's own banner doesn't mix with the JSON output.

| Variable           | Default                           | Purpose                             |
| ------------------ | --------------------------------- | ----------------------------------- |
| `BHMC_API_URL`     | `http://localhost:3333`           | NestJS admin API                    |
| `BHMC_DJANGO_URL`  | `http://localhost:8000`           | Django, for login and logout        |
| `BHMC_CREDENTIALS` | `~/.config/bhmc/credentials.json` | Token file (owner-only permissions) |

Tokens are stored per API URL, so a local login and a production login don't interfere.

## Conventions for commands

- **Output is JSON.** A command prints its result as JSON on stdout. A failure prints `{ "error": { "message", "status" } }` on stderr and exits with code 1. Prompts go to stderr.
- **Commands call the NestJS API**, not Django or the database. Business rules, permissions, and auditing live there. `ApiClient` sends the operator's token and `X-Admin-Client: cli`.
- **Changes are dry runs unless `--apply` is given.** A command that changes data prints a preview of exactly what it would do and changes nothing. With `--apply` it makes the change and prints the result. The API endpoint behind it should support the preview, so the preview and the real run share one code path.
- **Lists are paged** ([ADR 0008](../../docs/adr/0008-admin-lists-paged-records-addressable.md)). A list command takes `--search`, `--page`, and `--page-size` (via `listQuery` in `src/paging.ts`) and prints the API's `{ items, total, page, pageSize }`. Look a record up by id with its `GET /<things>/:id` endpoint, not by scanning a list.
- **One command per operation**, named for what it does (`readiness`, `inspect registration`, `season roll-forward`, `fees change`). Add the command to `src/index.ts` and its logic to a testable function that takes a `CommandContext`.
