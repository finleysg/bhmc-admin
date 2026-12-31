# Plan: the club absorbs all Stripe fees

Dec 30, 2026 · Stuart

Status: planned; no work is scheduled yet.

## Summary

Members pay the listed price and nothing more. Prices stay as they are, the separate card fee goes away, and the club pays Stripe out of what it collects. This is a working assumption from Stuart, and no code has changed.

The plan has four parts:

- **Charging:** remove the card fee from every payment, page and email.
- **Refunds:** a fee is refunded in full or not at all, for members and admins alike. The code already works this way.
- **Stripe fees:** record what Stripe actually takes from each payment, and report it by event and season.
- **Pro shop:** store a negotiated amount for greens fees, carts and patron cards, and report what the club owes.

## What the club absorbs

The cost is about 3% on large payments and 9% on a $5 event paid alone. These figures use Stripe’s standard rate of [2.9% + 30¢](https://stripe.com/pricing?goal=scale-support). Item prices come from an April 2026 weeknight event, and dues from the club’s About page.

| Payment                         | Member pays | Stripe takes | Club receives |
| ------------------------------- | ----------- | ------------ | ------------- |
| $5 event alone                  | $5.00       | $0.45        | $4.55         |
| $10 skins added later           | $10.00      | $0.59        | $9.41         |
| Event, skins, greens and cart   | $53.00      | $1.84        | $51.16        |
| Group of four, all of the above | $212.00     | $6.45        | $205.55       |
| Season dues                     | $150.00     | $4.65        | $145.35       |

The club’s FAQ says card fees are passed on “so we can use the full event fees for payouts”. Absorbing them means payouts shrink or the money comes from elsewhere, such as dues. Your Stripe dashboard’s fee total for 2026 would show the yearly cost.

## Decisions needed

The plan uses the assumption in the last column until someone decides otherwise.

| #   | Question                                                                                  | Who                | Assumption                                                |
| --- | ----------------------------------------------------------------------------------------- | ------------------ | --------------------------------------------------------- |
| 1   | Does the club absorb all Stripe fees, and what pays for it?                               | Officers           | Yes; funding is not decided                               |
| 2   | What does the pro shop get for each greens fee, cart, patron card and senior patron card? | Officers, pro shop | A dollar amount for each price, set per event             |
| 3   | Does the pro shop still get paid when a member is refunded?                               | Officers, pro shop | Decided by Stuart: no. Nothing is owed for a refunded fee |
| 4   | Can an admin refund any dollar amount, or only whole fees?                                | Stuart             | Decided by Stuart: whole fees only, in full or not at all |
| 5   | Should the site record payments made to the pro shop, or only what is owed?               | Stuart             | Decided by Stuart: only what is owed                      |
| 6   | If a member paid a card fee before the switch, is it refunded too?                        | Stuart             | No; the terms at the time apply                           |
| 7   | When should the switch happen?                                                            | Stuart             | Before 2027 season sign-up opens                          |

## Pro shop amounts

Today the finance report assumes the course is owed the full price of every greens and cart fee paid online. It doesn’t treat patron cards as owed to anyone.

- **Mark fee types as pass-through.** Greens Fee, Cart Fee, Patron Card and Sr. Patron Card would be marked. This replaces a list of names written into the code.
- **Store the pro shop amount beside each price.** A fee can have regular, member or senior, and session prices, so each needs its own amount.
- **Copy the amount onto each fee when it is paid.** A new agreement then doesn’t change what was owed for earlier events.
- **Set it for a whole season at once.** Season Fee Change would update pro shop amounts as well as prices.
- **Count only money the club collected.** Greens fees that members pay in the pro shop never reach the club, so they aren’t owed. Nothing is owed for a greens fee, cart or patron card that is refunded.

For the negotiation, the 2.9% part of Stripe’s fee comes to 70¢ on a $24 greens fee, 41¢ on a $14 cart and $1.74 on a $60 patron card. If the pro shop gets the full price, the club pays those costs on money it never keeps.

## Refunds

### Members, online

Dropping a player before sign-up ends refunds the full price of that player’s Stripe fees. The code already does this, so it only needs tests. Nothing is refunded automatically after sign-up ends.

### Admins

Admins choose which fees to refund when they drop a player or remove a fee. Each fee is refunded in full or not at all. The code already does this, so it only needs tests.

### What refunds cost

[Stripe keeps its fee when a payment is refunded](https://stripe.com/pricing?goal=scale-support). A full refund of the $53 payment above costs the club $1.84, and a rained-out event with 100 of them would cost about $184.

## Tracking Stripe fees

Each payment would store the fee Stripe actually took. Estimates aren’t enough, because other card types can cost more than the standard rate.

- **Source:** Stripe [provides the fee shortly after a payment succeeds](https://docs.stripe.com/expand/use-cases). A daily job would collect any that are missing.
- **Refunded payments:** the fee stays on record, since the club still paid it.
- **Past payments:** the same job could fill in 2026, giving the officers a real yearly figure.
- **Dispute fees:** Stripe charges these separately from payments. The season total should include them, and how to collect them needs checking during the build.

## Everything that touches payments

### New data to store

| Where                     | What                                   |
| ------------------------- | -------------------------------------- |
| Payment                   | Stripe’s actual fee, empty until known |
| Fee type                  | Whether it is pass-through             |
| Event fee and session fee | Pro shop amount for each price         |
| Fee a player paid         | Pro shop amount at the time            |

These need a migration and an updated `docs/database-schema.drawio` in the same pull request. The existing transaction fee column stays for older payments, and new payments store zero.

### Charging

| Area                                                             | Today                                             | Change                                        |
| ---------------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------- |
| Shared fee formula (`packages/domain`, `payment.ts`)             | Adds 2.9% + 30¢                                   | Remove it; the total is the sum of the prices |
| Member payments (`payments.service.ts`)                          | Adds the fee when creating, updating and charging | Charge the prices alone                       |
| Admin adds a player with payment due (`event-player.service.ts`) | Stores the fee twice                              | Store the price once                          |
| Check-in, taking over an online payment (`check-in.service.ts`)  | Recalculates the card fee                         | Use the prices alone                          |
| Check-in cash, direct payments, waived fees                      | No card fee                                       | No change                                     |

### What members see

| Area                                                                   | Change                                                         |
| ---------------------------------------------------------------------- | -------------------------------------------------------------- |
| Register, review and edit pages (`amount-due.tsx`, `payment-utils.ts`) | Remove the card fee line and its second formula                |
| Payment and completion pages                                           | None; they show the API’s total                                |
| Event page fee list                                                    | None; listed prices are what members pay                       |
| Confirmation and update emails                                         | Hide “Transaction Fees” when it is zero                        |
| Email to players an admin adds                                         | Remove the flat 3%, which is wrong today                       |
| Refund email                                                           | None; it shows the amount refunded                             |
| “Online sign-up fees” FAQ                                              | Rewrite; it says members pay card fees and don’t get them back |
| Refund policy                                                          | Check it still matches; it requires 24 hours’ notice           |

### Admin and tools

| Area                                           | Change                                              |
| ---------------------------------------------- | --------------------------------------------------- |
| Event fee setup and session fees               | Add the pro shop amount for pass-through fees       |
| Fee types                                      | Add the pass-through mark                           |
| Season Fee Change and copying a season forward | Include pro shop amounts                            |
| Readiness checks                               | Warn when a pass-through fee has no pro shop amount |
| Drop players and Registration Inspector        | Show Stripe’s actual fee; refunds don’t change      |
| Check-in                                       | Use the pass-through mark instead of fee names      |
| Closeout skins warning                         | None; skins prices don’t change                     |
| Golf Genius roster                             | None; it sends the same amounts                     |
| `bhmc` command line and MCP tools              | Match the changes to fees and reports               |

## Reports

| Report                          | Change                                                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Finance: Stripe fees            | Use Stripe’s actual fee; warn when one is missing. Older payments fall back to the recorded card fee. |
| Finance: pass-through fees      | Use the pro shop amounts and add patron cards                                                         |
| Finance: refunds                | None; a partial refund made in the Stripe dashboard would still be listed as unmatched                |
| Finance: balance                | Falls by the Stripe fees the club absorbs                                                             |
| Payment report and Excel export | Keep Transaction Fee for older payments and add Stripe Fee                                            |
| New: Stripe fees by season      | Payments, amount charged, Stripe fees and refunds for each event, with a total                        |
| New: owed to the pro shop       | Count, collected, refunded and owed for each fee type and event, over a date range                    |

## Payments made before the switch

Older records stay as they are, and each payment keeps its own card fee. Old and new payments can sit side by side in one registration.

| Case                                 | What happens                                            |
| ------------------------------------ | ------------------------------------------------------- |
| Paid before, refunded after          | Fees are refunded; the old card fee is not (decision 6) |
| Card payment under way at the switch | Completes at the old total, which is what was recorded  |
| Payment page open but not submitted  | The total has changed, so the member may need to reload |
| Admin payment request not yet paid   | Charged at the listed price, with no card fee           |

Prices aren’t changing, so the switch can happen while events are open. A quiet time is still best.

## Order of work

Each step is its own pull request. Steps 1 to 3 don’t change what members pay, so they can go live before the officers decide.

1. **API pricing groundwork.** Worth doing whatever is decided.
2. **Track Stripe’s actual fees.** Add the daily job, the season report, and 2026 history.
3. **Pro shop amounts.** Add the fee setup, season tools and report. Until amounts are agreed, each defaults to the full price.
4. **Remove the card fee.** Change the API, then the public site and emails, and rewrite the FAQ on the same day.

## Testing

- **Automated tests, in the cloud with made-up data:** member sign-up, added skins, group payments, admin payment requests, cash check-in, and refunds of one fee or several.
- **Report tests:** an event mixing older payments, new payments, refunds and pass-through fees, checked against totals worked out by hand.
- **Final check on the MacBook, with the Stripe sandbox:** the listed price, review page, charge and email must match. Then refund one fee, and compare the recorded Stripe fee with the sandbox dashboard.

## Release and going back

- **Release order:** the API first, because it applies database changes, then the admin and public sites.
- **During step 4:** the review page briefly shows the old card fee while the payment page charges less.
- **Going back:** release the previous version. Payments made without a card fee stay valid.

## Related problem found

- **Replacing a player:** the greens fee difference is looked up under the code `GREENS`, but the live fee type’s code is `G`. Admins and players are probably never told about a difference. This needs its own small fix.
