# Two databases: booking and payment

## Manual demonstration

Use two psql terminals.

Terminal 1, hotel database:

```sql
BEGIN;
INSERT INTO reservations (id, guest_name, guest_email, room, check_in, check_out, status)
VALUES ('R900', 'Maya', 'maya@example.com', 'R7', '2026-11-12', '2026-11-14', 'Confirmed');
COMMIT;
```

Terminal 2, payments database:

```sql
SELECT * FROM deposits WHERE reservation_id = 'R900';
```

The result is empty: the hotel booking exists with no payment.

## Promise-first demonstration

Terminal 1, payments:

```sql
BEGIN;
INSERT INTO deposits (reservation_id, amount, status) VALUES ('R901', 100, 'Prepared');
PREPARE TRANSACTION 'R901-payment';
```

Terminal 2, hotel:

```sql
BEGIN;
INSERT INTO reservations (id, guest_name, guest_email, room, check_in, check_out, status)
VALUES ('R901', 'Maya', 'maya@example.com', 'R7', '2026-11-12', '2026-11-14', 'Confirmed');
PREPARE TRANSACTION 'R901-hotel';
```

Finish both or neither:

```sql
COMMIT PREPARED 'R901-payment';
COMMIT PREPARED 'R901-hotel';
```

If a coordinator is killed between PREPARE and COMMIT, the payment and hotel databases retain prepared transactions. They hold locks and may block reads or cleanup. The guest waits because the job has no final answer yet. Recover it by reading `coordinator_decisions`, applying the recorded decision to every participant, and issuing `COMMIT PREPARED` or `ROLLBACK PREPARED` by transaction ID on each database. PostgreSQL prepared transactions hold no application-level queue lock, but participant locks remain while the prepared transaction is unresolved.

```sql
-- In hotel
SELECT transaction_id, status FROM coordinator_decisions;
COMMIT PREPARED 'R901-hotel';
-- or ROLLBACK PREPARED 'R901-hotel';

-- In payments
COMMIT PREPARED 'R901-payment';
-- or ROLLBACK PREPARED 'R901-payment';
```
