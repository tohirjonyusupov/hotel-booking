# Booking saga trace

## Hold, charge, confirm

The booking saga records `saga_runs`. It holds the room in the reservation store, calls the card company, confirms the room if charged, or releases the hold and records `Declined` if the card is refused.

```sql
SELECT saga_id, status, reservation_id, card_action, error FROM saga_runs;
```

Set `HOTEL_CARD_DECLINE=1` to decline; set `HOTEL_CRASH_AFTER_CHARGE=1` in the process that runs after a charge to simulate a crash switch. The app writes `RefundRequired` before throwing.

## Crash after charge and refused refund

Kill the app after the charge. Restart with `recoverPendingSagas`; it reads `RefundRequired` runs and retries the refund. Set `HOTEL_REFUND_REFUSED=1` to make the card company refuse the refund. The run remains in `RefundRequired`, while the front desk can inspect the in-tray by:

```sql
SELECT saga_id, reservation_id, status, error
FROM saga_runs
WHERE status = 'RefundRequired';
```

A refused refund is not silently retried forever. Recovery repeats it on startup or the retry path, and the operator applies the refund manually if the card company remains unavailable.
