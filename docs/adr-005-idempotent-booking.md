# ADR-005: Idempotent booking requests

Status: Accepted, 13 December 2026

## Context
A client can lose the HTTP response after the booking transaction has committed. Retrying the POST creates the real double-booking bug: Maya's own key repeats her room and receives 409 rather than the original accepted answer. A second copy of the request must not create a second reservation or guess at the result of a reused key.

## Decision
Clients may send an `Idempotency-Key` header. POST hashes the canonical booking fields and, in a PostgreSQL transaction, claims the key and writes the reservation together. A repeated key is checked against the stored request hash. The same request returns the stored outcome and reservation ID; a different request returns 422. The in-memory implementation follows the same contract.

HTTP retries use exponential backoff with full jitter and a fixed deadline. The helper is for transient failures; it does not make a non-idempotent operation safe.

## Rejected alternatives
1. Deduplicate only in the API process: lost state on restart and unsafe across instances.
2. Return 409 for every repeated key: prevents guessing but makes lost replies indistinguishable from real conflicts.
3. Store only a reservation ID: it does not preserve unavailable or invalid results and cannot validate request equivalence.
4. Rely on Redis alone: an availability cache is unsuitable for durable answer authority.

## Consequences
+ A repeated accepted booking creates no second row or notification side effect.
+ Key reuse with changed fields is explicit and reviewable as 422.
+ The key and reservation commit together, giving one database-level claim.
- Idempotency keys require retention and cleanup policy; no TTL is implemented here.
- Notification delivery remains outside the booking transaction and may be redelivered or fail.
- This decision does not cover general event deduplication, authorization, or distributed exactly-once delivery.
