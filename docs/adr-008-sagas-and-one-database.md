# ADR-008: Sagas and one-database transactions

Status: Accepted, 13 December 2026

## Context
Hotel operations have different durability boundaries. Booking and idempotency share PostgreSQL and are naturally atomic. Card charging, email, external card refunds, and delayed recovery cross process or company boundaries and cannot be folded into one database transaction.

## Decision
Use one-database transactions for room reservation, overlap checks, idempotency keys, and the booking confirmation outbox. Use a transactional outbox for notifications. Use a durable saga for Hold -> Charge -> Confirm: a card decline compensates by releasing the hold, and a crash after charge enters `RefundRequired` for recovery.

Saga state lives in `saga_runs`. Refund refusal remains pending and visible to operators instead of pretending the refund succeeded.

Use version vectors for special concurrent room-edit requests. Only authoritative accepted increments advance a resource; older/refused requests and concurrent edits go to `clashes`.

## What stays in one database
- Reservation and idempotency-key writes.
- Coordinator decision records used by the booking 2PC unit.
- Outbox publication note and email handled IDs.
- Clash evidence and operator review state.

## What becomes a saga
- Card Hold/Charge and booking confirmation.
- Card refund after a crash or later compensation failure.
- External email relay, which uses at-least-once outbox delivery plus idempotent handling.

## Consequences
+ Booking state and notification intent commit together.
+ Card and email failures are visible and recoverable.
+ Concurrent machine edits retain evidence rather than silently overwriting.
- Sagas require compensation and operator procedures.
- Refund and email external systems do not provide a universal exactly-once protocol.
- Version-vector conflict resolution requires front-desk or domain policy for final state.
