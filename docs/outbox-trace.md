# Outbox trace

## Part 1: the lost confirmation

With the old in-memory queue, kill the app immediately after PostgreSQL commits a booking. The queue still held in its process memory, so no relay reads it after restart and no confirmation email exists. Check `SELECT * FROM emails WHERE message_id LIKE 'confirmation-%';` and observe no rows.

## Part 2: the outbox and relay

The booking transaction now inserts the reservation, idempotency record, and `outbox` row together. Publishing means reading unpublished outbox rows and handing each payload to the notification sender; marking published is a separate second step. Repeat delivery is safe because `emails(message_id)` records handled emails and the email sender skips an existing message ID.

Verify with:

```sql
SELECT id, type, published, payload FROM outbox;
SELECT message_id, status FROM emails;
```

A crash after publish-before-mark leaves the outbox row unpublished. Restart the relay, it republishes, and the email service deduplicates on `message_id`.
