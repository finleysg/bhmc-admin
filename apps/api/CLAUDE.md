# CLAUDE.md

## API (nestjs)

This project is responsible for four primary functions:

1. administrative actions (requires admin user)
2. user registration flow (requires authenticated user)
3. Stripe integration (payments and refunds)
4. sign-in and accounts ([ADR 0009](../../docs/adr/0009-api-owns-sign-in.md))

### Patterns

- **Barrel Exports**: Each module exports public API via `index.ts`
- **Domain-Driven Design**: Service/controller/DTO layers per module
- **TypeScript**: Strict mode, no `any` in production code
- **Configuration**: .env files validated with Joi
- **Admin audit**: every new or touched admin write records an entry with `AuditService.record(tx, context, …)` inside the same transaction as the change (never after it). Read the "before" values inside that transaction with a locking read (`.for("update")`, e.g. `RegistrationRepository.lockPlayer`); a plain read is a stale snapshot under concurrent writes. Controllers get the context with the `@Audit()` parameter decorator. See `src/audit`.
- **Database**: Drizzle ORM. The API owns the schema and its migrations; see `src/database/README.md`

## Naming Conventions

| Layer      | File                               | Class                            |
| ---------- | ---------------------------------- | -------------------------------- |
| Controller | `admin-registration.controller.ts` | `AdminRegistrationController`    |
| Service    | `admin-registration.service.ts`    | `AdminRegistrationService`       |
| Repository | `registration.repository.ts`       | `RegistrationRepository`         |
| Error      | `registration.errors.ts`           | `SlotConflictError`              |
| Mapper     | `mappers.ts`                       | `toPlayer()`, `toRegistration()` |

### Data Flow

```
Controller → Service → Repository → Drizzle
     ↓           ↓           ↓
   DTO      Domain Type    Row Type
```

- **Repositories**: Accept/return row types or primitives, throw `Error` on not found
- **Services**: Accept/return domain types, throw `HttpException` subclasses
- **Mappers**: `to{DomainType}(row)` functions bridge rows → domain types
