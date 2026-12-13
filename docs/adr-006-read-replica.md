# ADR-006: Reading reservations from a PostgreSQL replica

Status: Accepted, 13 December 2026

## Context
Availability searches and individual reservation reads can serve from copies, but booking state must remain consistent. A streaming replica can be temporarily behind or unavailable. A guest who just wrote must not observe an empty stale read from that lag.

## Decision
Use the PostgreSQL read replica for ordinary `GET /reservations/{id}` reads. After a successful POST or DELETE, set an HttpOnly `hotel-primary-until` cookie containing a five-second deadline. The router sends reads carrying an unexpired cookie to the primary; after the deadline, reads may return to the replica. Replica connection failures fall back to the primary.

Writes and idempotency claims always use the primary. Availability remains primary-backed unless caching has already explicitly opted into stale copies.

## Accepted stale reads
- Reservation detail may show a state that is at most the replica lag after the five-second RYW window ends.
- Cancelled, created, and notification state is not guaranteed to be visible immediately on a replica.
- The replica is not a source for comparing two simultaneous bookings or for enforcing overlap constraints.

## Rejected alternatives
1. Always read the primary: simplest and fresh, but gives away the replica's read-scaling benefit.
2. A fixed delay before replica reads: still stale under variable load and does not handle a stopped replica.
3. Read every reservation through Redis: would add an eviction/invalidity window and make Redis a correctness store.
4. Promoting the replica automatically: not implemented; promotion and split-brain handling require a failover controller.

## Consequences
+ Ordinary detail reads can spread read load across the replica.
+ A guest sees their own accepted or cancelled write for five seconds even while the replica pauses.
+ Replica failure does not prevent correct reads because of primary fallback.
- Reads outside the window may be stale for the observed replay lag.
- Cookie routing is client-specific and not a system-wide freshness barrier.
- Replica fallback adds primary read load during outages or replay pauses.
