# Read replica lag

## Measuring lag

Use the primary to write a reservation, then poll both sides for the first matching row. The PostgreSQL replay distance is a direct number:

```sql
SELECT CASE WHEN pg_last_wal_receive_lsn() IS NULL THEN NULL
            ELSE pg_wal_lsn_diff(pg_last_wal_receive_lsn(), pg_last_wal_replay_lsn()) END AS replay_bytes;
```

Quiet-state check: run the query several times with no writes and record the replay byte difference. It should normally be 0 bytes, with occasional small values while the standby catches up.

Burst check: repeatedly insert or update reservations and, at the same time, poll the standby for its newest reservation or `pg_last_xact_replay_timestamp()`. Record both replay_bytes and elapsed milliseconds from primary commit to standby visibility. "Replicas catch up" is a byte count; a client-visible empty refresh is a delay in transaction replay, so neither measurement should be replaced by the other.

The last observed value under each load is the number that lies: replay bytes are transport/replay distance, while elapsed milliseconds are the user-visible stale window.

When the replica is stopped: `docker compose stop replica` leaves GET /reservations/{id} routing without a live standby; the application falls back to the primary rather than returning stale or false 404 results.
Then make every booking wait for it: set `HOTEL_SLOW_STEP=...` while the replica is stopped and issue writes; the booking transaction still reaches the primary and its own read is routed to the primary by the five-second cookie.
Stop it again: `docker compose stop replica`; verify the primary write succeeds and the RYW read succeeds while ordinary uncooked reads fall back to the primary.
