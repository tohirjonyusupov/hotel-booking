export class OutboxRelay {
  constructor(outbox, sender) {
    this.outbox = outbox;
    this.sender = sender;
  }

  async relayOne(message) {
    await this.sender.sendConfirmation(message.payload);
    await this.outbox.published(message.id);
  }

  async relayAll() {
    const messages = await this.outbox.unpublished();
    for (const message of messages) await this.relayOne(message);
    return messages.length;
  }
}

export class PostgresOutbox {
  constructor(pool) { this.pool = pool; }
  async add(message) {
    await this.pool.query(
      `INSERT INTO outbox (id, type, payload, published)
       VALUES ($1, $2, $3::jsonb, false)
       ON CONFLICT (id) DO NOTHING`,
      [message.id, message.type, JSON.stringify(message.payload)]);
  }
  async unpublished() {
    const result = await this.pool.query('SELECT id, type, payload FROM outbox WHERE published = false ORDER BY created_at, id');
    return result.rows.map(row => ({ id: row.id, type: row.type, payload: row.payload }));
  }
  async published(id) {
    await this.pool.query('UPDATE outbox SET published = true WHERE id = $1', [id]);
  }
}

export class PostgresHandledEmails {
  constructor(pool) { this.pool = pool; }
  async has(messageId) {
    const result = await this.pool.query('SELECT 1 FROM emails WHERE message_id = $1', [messageId]);
    return result.rows.length > 0;
  }
  async mark(messageId, status = 'Sent') {
    await this.pool.query(
      `INSERT INTO emails (message_id, status, handled_at) VALUES ($1, $2, now())
       ON CONFLICT (message_id) DO UPDATE SET status = EXCLUDED.status, handled_at = now()`,
      [messageId, status]);
  }
}
