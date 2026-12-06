# ADR-003: Prevent double booking at the database boundary

Status: Accepted, 6 December 2026

## Context
A check followed by a save can interleave across two requests or two app instances. Neither an in-process lock nor application-only validation protects the invariant with multiple copies.

## Decision
Store confirmed reservations in PostgreSQL with a GiST exclusion constraint over room and the half-open date range. The sequence `reservation_id_seq` allocates IDs. A PostgreSQL SQLSTATE `23P01` is mapped to `OverlapRejected`, then to HTTP 409 `Unavailable`.

## Rejected alternatives
1. In-app lock: fast, but only serializes requests in one process; a second instance bypasses it.
2. `SELECT … FOR UPDATE` on a guard row: serializes writers, but every booking path must acquire the same guard and it adds lock-wait coupling.
3. Optimistic version on a guard row: allows retry instead of waiting, but every writer and retry must implement the version protocol and can still bypass it through direct SQL.

## Consequences
+ The database enforces “no two confirmed reservations share a room night” for every code path.
+ Two app copies and direct database writes both fail consistently.
- PostgreSQL-specific constraint syntax and GiST operations are required.
- Concurrent overlap inserts consume the winning ordering differently and the losing request receives 409.
- A retry policy is still needed for transient database errors, but is separate from the invariant.
