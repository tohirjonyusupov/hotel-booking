# Two-phase commit cost

Run the same booking job 200 times without 2PC and 200 times with PostgreSQL PREPARE TRANSACTION. Record wall time, database round trips, lock-held time, and application-visible completion time.

Suggested measurement:

```powershell
Measure-Command { 1..200 | ForEach-Object { curl.exe -s -X POST http://localhost:5080/reservations -H "Content-Type: application/json" -d '{...}' } }
```

Use different rooms/nights or unique idempotency keys for each iteration.

## What to expect

- Both measurements add database work, but the promise-first path adds one extra round trip per participant, plus coordinator decision writes and `PREPARE TRANSACTION` work.
- The promise-first path holds row and transaction locks for both prepare and decision phases; ordinary commit returns sooner.
- Tail latency is worse because the guest waits for both databases to acknowledge the promise and for the final commit decision.
- In a local LAN or container network, the cost is visible as extra milliseconds; across failure domains it can become seconds or unavailable timeouts.
- Idempotency and replay limit duplicate deposits and reservations, but do not remove the 2PC latency or prepared-transaction window.

The measured 200-run report should replace these estimates with median, p95, and p99 duration, and note whether the payment database was local or remote.
