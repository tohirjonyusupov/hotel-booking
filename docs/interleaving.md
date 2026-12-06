# P09 · Booking interleavings

## Reproduction
Two statements are started for Maya and Omar, both for R7 on 12–14 November.

1. Maya checks for overlap.
2. Omar checks for overlap.
3. Both see no confirmed overlap.
4. Maya saves R101.
5. Omar saves R102.

With `HOTEL_SLOW_STEP=1000`, both HTTP requests overlap while waiting. Both can pass the check, so the original in-memory and PostgreSQL implementations can accept the room twice.

## Second app instance
The app-internal JavaScript interleaving is not a database fix. Running a second copy gives each copy its own in-memory store, and both POSTs can still be confirmed because the database has no guard in the original schema.

## Repair measurements
- `SELECT … FOR UPDATE`: lock a guard row in transaction A, then start transaction B. B waits until A commits or rolls back. It prevents concurrent writers only if every writer follows the same protocol.
- Optimistic version: both transactions read the same guard version, but the second update detects the changed version and retries. The retry is measured rather than waiting on a row lock.
- Exclusion constraint: PostgreSQL checks overlapping confirmed stays on every insert. No application instance or direct SQL connection can bypass the rule.

## Result
The exclusion constraint is retained. Locking and optimistic checks are defensive or protocol-dependent; the database constraint is the invariant of last resort.
