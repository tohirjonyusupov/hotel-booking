# ADR-004: A bounded worker queue for confirmations

Status: Accepted, 6 December 2026

## Context
Confirmation email is secondary to a successful booking. The request must answer quickly and stay correct when the mail server is slow or unavailable. The work is one small in-process background task, not the database transaction.

## Decision
Use a bounded FIFO queue with one worker for confirmation messages. `sendConfirmation` is non-blocking for the HTTP path, the queue has a configurable capacity, and SIGINT/SIGTERM drain it before shutdown.

## Rejected concurrency shapes
1. Direct send: simple, but couples booking latency and success to the mail server.
2. An unbounded queue: decouples latency, but memory grows without limit.
3. One goroutine/task per email: uses worker resources and mail-server connections without a bound.
4. A thread pool in the app: more control, but unnecessary complexity for this small single-process simulated sender.
5. Multiple queue workers: faster only after demonstrated capacity need and can multiply mail-server load.

## Consequences
+ HTTP booking latency excludes mail-server latency.
+ A full queue produces countable backpressure without changing booking 201 behavior.
- Messages can be lost on process/host failure because the queue is memory-only.
- Delivery and retries are not durable; shutdown only drains the process.
