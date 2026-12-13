# ADR-007: Two-phase commit for paid bookings

Status: Accepted, 13 December 2026

## Context
A hotel booking and a payment deposit are in separate PostgreSQL databases. A normal one-database transaction cannot span both. An order of writes can leave a paid booking without a deposit or a payment for a reservation that never commits.

## Decision
Use PostgreSQL two-phase commit for the narrow booking-and-deposit job. The reservation and deposit transactions are prepared first. The coordinator durably records `Prepared`, then `Committed` or `Aborted` in `coordinator_decisions`. It commits or rolls back each prepared transaction according to that decision.

The coordinator is the recovery authority. Repeated startup or retry scans its decisions and finishes unresolved prepared transactions. Idempotency keys still protect request replay.

## When 2PC is used
- A paid booking job that must atomically represent the reservation and deposit.
- The explicit deposit state changes that participate in the booking job.

## When 2PC is not used
- Availability searches and cache refreshes.
- Confirmation email, notification queues, and audit fan-out.
- Refunds, cancellations, or later financial adjustments unless a separate compensating workflow is chosen.
- Large batch jobs or high-contention writes that would hold cross-database locks.

## Consequences
+ A prepared reservation and deposit can be recovered by a durable coordinator decision.
+ Neither the happy path nor the recovery path guesses across participants.
- Two databases become part of one blocking protocol, increasing latency and lock hold time.
- Coordinator failure leaves prepared transactions; recovery can block cleanup until the decision is applied.
- PostgreSQL prepared transactions do not solve network partitions, malicious changes, or external card-network exactly-once behavior.
- 2PC is not used for the entire hotel system, only this small financial unit of work.
