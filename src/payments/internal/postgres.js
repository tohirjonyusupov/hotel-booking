import pg from 'pg';
import { PaymentStatus } from '../index.js';

export class PostgresPaymentService {
  constructor(pool) {
    this.pool = pool;
  }

  takeDeposit(reservationId, amount) {
    return amount > 0 ? PaymentStatus.Paid : PaymentStatus.Declined;
  }

  async prepare(reservationId, amount, transactionId = `payment-${reservationId}`) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO deposits (reservation_id, amount, status) VALUES ($1, $2, 'Prepared')
         ON CONFLICT (reservation_id) DO UPDATE SET amount = EXCLUDED.amount, status = 'Prepared'`,
        [reservationId, amount]);
      await client.query(`PREPARE TRANSACTION '${transactionId.replace(/'/g, "''")}'`);
      return { client, transactionId, reservationId, amount };
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      client.release();
      throw error;
    }
  }

  async commit(transactionId) {
    const client = await this.pool.connect();
    try { await client.query(`COMMIT PREPARED '${transactionId.replace(/'/g, "''")}'`); }
    finally { client.release(); }
  }

  async rollback(transactionId) {
    const client = await this.pool.connect();
    try { await client.query(`ROLLBACK PREPARED '${transactionId.replace(/'/g, "''")}'`); }
    finally { client.release(); }
  }
}

export class PostgresPaymentStore extends PostgresPaymentService {}
