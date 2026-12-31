# Registration Module

Handles event registration, slot reservations, payments, and real-time updates.

## User Endpoints

### Registration

| Method | Path                                | Description                        |
| ------ | ----------------------------------- | ---------------------------------- |
| POST   | `/registration`                     | Reserve slots for an event         |
| GET    | `/registration/:id`                 | Get registration by ID             |
| PUT    | `/registration/:id/cancel`          | Cancel registration                |
| PATCH  | `/registration/:id`                 | Update notes                       |
| PATCH  | `/registration/slots/:id`           | Update slot player assignment      |
| PUT    | `/registration/:id/add-players`     | Add players to registration group  |
| PUT    | `/registration/:id/release-players` | Release added players not paid for |

### My Group

A member managing the group they are in (`players/member-group.controller.ts`). The group is found from the caller's player, so a member can't reach another group.

| Method | Path                                   | Description                                                     |
| ------ | -------------------------------------- | --------------------------------------------------------------- |
| GET    | `/events/:eventId/my-group`            | The caller's group                                              |
| GET    | `/events/:eventId/my-group/open-spots` | Starts on a course with room (`courseId`, `players`)            |
| POST   | `/events/:eventId/my-group/drop`       | Drop players; before signups end their Stripe fees are refunded |
| POST   | `/events/:eventId/my-group/move`       | Move the whole group to a start with room                       |
| POST   | `/events/:eventId/my-group/replace`    | Put another player in a slot                                    |

## Event Player Management (Event Admin)

`players/event-players.controller.ts`, backed by `EventPlayerService`. Each change validates and writes against locked rows in one transaction, with its audit entry and change log entry; Stripe refunds run before it and emails and broadcasts after. Each change also has a `…/preview` (`POST`) with the same checks, changing nothing, for the CLI. The MCP tools call the same service.

| Method | Path                                              | Description                                                         |
| ------ | ------------------------------------------------- | ------------------------------------------------------------------- |
| GET    | `/events/:eventId/players`                        | The event's players (paged, `q`)                                    |
| POST   | `/events/:eventId/players`                        | Add players as a new group (payment requested, paid, later, waived) |
| GET    | `/events/:eventId/groups/:registrationId`         | A group: slots, players, fees (refundable or not), notes            |
| GET    | `/events/:eventId/open-spots`                     | Starts on a course with room (`courseId`, `players`)                |
| POST   | `/events/:eventId/groups/:registrationId/drop`    | Drop players, refunding the given Stripe fees first                 |
| POST   | `/events/:eventId/groups/:registrationId/move`    | Move players to a start with room (a new group on another course)   |
| POST   | `/events/:eventId/groups/:registrationId/replace` | Put another player in a slot                                        |
| PUT    | `/events/:eventId/groups/:registrationId/notes`   | Set the group's notes                                               |
| POST   | `/events/:eventId/swap`                           | Swap the players of two slots in different groups                   |

Audit operations: `registration.players.add`, `.players.drop`, `.players.move`, `.player.replace`, `.players.swap`, and `registration.notes.update`.

Player lookups for admin pickers stay at `GET /registration/players` and `GET|PATCH /registration/players/:playerId`.

### Payments

| Method | Path                           | Description                    |
| ------ | ------------------------------ | ------------------------------ |
| POST   | `/payments`                    | Create payment record          |
| PUT    | `/payments/:id`                | Update payment details         |
| POST   | `/payments/:id/payment-intent` | Create Stripe PaymentIntent    |
| POST   | `/payments/:id/complete-free`  | Complete a $0 sign-up          |
| POST   | `/payments/customer-session`   | Create Stripe customer session |
| GET    | `/payments/:id/stripe-amount`  | Get amount in cents with fees  |

## SSE Live Updates

Real-time registration updates via Server-Sent Events.

### Endpoint

```
GET /registration/:eventId/live
```

### Connecting (JavaScript)

```javascript
const eventSource = new EventSource("/api/registration/123/live")

eventSource.addEventListener("update", (event) => {
	const data = JSON.parse(event.data)
	console.log("Slots updated:", data.slots)
	console.log("Current wave:", data.currentWave)
})

eventSource.addEventListener("heartbeat", () => {
	// Connection alive - no action needed
})

eventSource.addEventListener("error", (event) => {
	console.error("Stream error:", JSON.parse(event.data))
})

// Handle connection errors
eventSource.onerror = () => {
	eventSource.close()
	// Reconnect after delay
	setTimeout(() => connectSSE(), 5000)
}
```

### Message Types

| Type        | Description            | Data                      |
| ----------- | ---------------------- | ------------------------- |
| `update`    | Slot state changed     | `RegistrationUpdateEvent` |
| `heartbeat` | Keep-alive (every 30s) | Empty                     |
| `error`     | Stream error           | `{ error: string }`       |

### Update Event Payload

```typescript
{
  eventId: number
  slots: [{
    id: number
    status: 'A' | 'P' | 'R' | 'W' | 'C'  // Available, Pending, Reserved, etc.
    player: { id, firstName, lastName, email } | null
    hole: { id, holeNumber } | null
    wave?: { wave: number, isOpen: boolean, opens: string }
  }]
  currentWave: number
  timestamp: string  // ISO date
}
```

### Behavior

- **Debounced**: Updates batched with 2s delay
- **Wave tracking**: Emits update when priority wave changes
- **Auto-cleanup**: Stream resources freed 5 min after last subscriber disconnects
