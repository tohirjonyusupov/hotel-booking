import { Guest, Reservation, ReservationStatus } from '../domain.js';
import { OverlapRejected, IdempotencyKeyMismatch, IdempotencyKeyConflict } from './store.js';

export class PostgresReservationStore {
  #pool;
  #rooms;
  #pending = [];
  #pendingCount = 0;

  constructor(pool, rooms) {
    this.#pool = pool;
    this.#rooms = rooms;
  }

  get count() {
    return this.#pendingCount;
  }

  async nextReservationId() {
    const result = await this.#pool.query("SELECT 'R' || nextval('reservation_id_seq')::text AS id");
    return result.rows[0].id;
  }

  async hasOverlap(room, stay) {
    const result = await this.#pool.query(
      `SELECT EXISTS (
        SELECT 1 FROM reservations
        WHERE room = $1 AND status = 'Confirmed'
          AND check_in < $3 AND check_out > $2
      ) AS overlap`,
      [room.number, stay.checkIn.toISOString().slice(0, 10), stay.checkOut.toISOString().slice(0, 10)]);
    return result.rows[0].overlap;
  }

  async save(reservation) {
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO reservations
         (id, guest_name, guest_email, room, check_in, check_out, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [reservation.id, reservation.guest.name, reservation.guest.email, reservation.room.number,
          reservation.stay.checkIn.toISOString().slice(0, 10), reservation.stay.checkOut.toISOString().slice(0, 10), reservation.status]);
      await client.query(
        `INSERT INTO outbox (id, type, payload, published)
         VALUES ($1, 'booking-confirmation', $2::jsonb, false)
         ON CONFLICT (id) DO NOTHING`,
        [`confirmation-${reservation.id}`, JSON.stringify({
          messageId: `confirmation-${reservation.id}`,
          reservationId: reservation.id,
          guestEmail: reservation.guest.email,
          roomNumber: reservation.room.number,
          checkIn: reservation.stay.checkIn.toISOString().slice(0, 10),
          checkOut: reservation.stay.checkOut.toISOString().slice(0, 10),
        })]);
      await client.query('COMMIT');
      this.#pendingCount++;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      if (error?.code === '23P01') throw new OverlapRejected();
      throw error;
    } finally {
      client.release();
    }
  }

  async find(id) {
    const result = await this.#pool.query('SELECT * FROM reservations WHERE id = $1', [id]);
    if (result.rows.length === 0) return null;
    const row = result.rows[0];
    const room = this.#rooms.find(candidate => candidate.number === row.room);
    if (!room) return null;
    const stay = {
      checkIn: new Date(`${row.check_in.toISOString ? row.check_in.toISOString().slice(0, 10) : row.check_in}T00:00:00Z`),
      checkOut: new Date(`${row.check_out.toISOString ? row.check_out.toISOString().slice(0, 10) : row.check_out}T00:00:00Z`),
    };
    const reservation = new Reservation(row.id, new Guest(row.guest_name, row.guest_email), room, {
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      isValid: () => stay.checkOut > stay.checkIn,
      overlaps: other => stay.checkIn < other.checkOut && other.checkIn < stay.checkOut,
    });
    if (row.status === ReservationStatus.Cancelled) reservation.cancel();

    if (row.status === ReservationStatus.Confirmed) {
      const originalCancel = reservation.cancel.bind(reservation);
      reservation.cancel = () => {
        if (!originalCancel()) return false;
        this.#pending.push(reservation);
        return true;
      };
    }
    return reservation;
  }

  async countConfirmed(room, stay) {
    const result = await this.#pool.query(
      `SELECT COUNT(*)::int AS count FROM reservations
       WHERE room = $1 AND status = 'Confirmed'
         AND check_in < $3 AND check_out > $2`,
      [room.number, stay.checkIn.toISOString().slice(0, 10), stay.checkOut.toISOString().slice(0, 10)]);
    return result.rows[0].count;
  }

  async saveChanges() {
    for (const reservation of this.#pending.splice(0)) {
      await this.#pool.query(
        'UPDATE reservations SET status = $2 WHERE id = $1',
        [reservation.id, reservation.status]);
    }
  }

  async findIdempotency(key) {
    const result = await this.#pool.query(
      'SELECT key, request_hash, outcome, reservation_id, notification_failed FROM idempotency_keys WHERE key = $1',
      [key]);
    if (result.rows.length === 0) return null;
    const row = result.rows[0];
    return {
      requestHash: row.request_hash,
      answer: {
        outcome: row.outcome,
        reservationId: row.reservation_id,
        notificationFailed: row.notification_failed,
      },
    };
  }

  async #existingOrConflict(client, key, requestHash) {
    const result = await client.query(
      'SELECT request_hash, outcome, reservation_id, notification_failed FROM idempotency_keys WHERE key = $1',
      [key]);
    if (result.rows.length === 0) return null;
    const row = result.rows[0];
    if (row.request_hash !== requestHash) throw new IdempotencyKeyMismatch();
    return { outcome: row.outcome, reservationId: row.reservation_id, notificationFailed: row.notification_failed };
  }

  async saveIdempotencyAnswer(key, requestHash, answer) {
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await this.#existingOrConflict(client, key, requestHash);
      if (existing) {
        await client.query('COMMIT');
        throw new IdempotencyKeyConflict(existing);
      }
      await client.query(
        `INSERT INTO idempotency_keys (key, request_hash, outcome, reservation_id, notification_failed)
         VALUES ($1, $2, $3, $4, $5)`,
        [key, requestHash, answer.outcome, answer.reservationId, answer.notificationFailed]);
      await client.query('COMMIT');
      return answer;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      if (error?.code === '23505') {
        const existing = await this.findIdempotency(key);
        if (!existing) throw error;
        if (existing.requestHash !== requestHash) throw new IdempotencyKeyMismatch();
        throw new IdempotencyKeyConflict(existing.answer);
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async saveIdempotent(reservation, key, requestHash) {
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await this.#existingOrConflict(client, key, requestHash);
      if (existing) {
        await client.query('COMMIT');
        throw new IdempotencyKeyConflict(existing);
      }
      await client.query(
        `INSERT INTO idempotency_keys (key, request_hash, outcome, reservation_id, notification_failed)
         VALUES ($1, $2, 'Accepted', $3, false)`,
        [key, requestHash, reservation.id]);
      await client.query(
        `INSERT INTO reservations
         (id, guest_name, guest_email, room, check_in, check_out, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [reservation.id, reservation.guest.name, reservation.guest.email, reservation.room.number,
          reservation.stay.checkIn.toISOString().slice(0, 10), reservation.stay.checkOut.toISOString().slice(0, 10), reservation.status]);
      await client.query(
        `INSERT INTO outbox (id, type, payload, published)
         VALUES ($1, 'booking-confirmation', $2::jsonb, false)
         ON CONFLICT (id) DO NOTHING`,
        [`confirmation-${reservation.id}`, JSON.stringify({
          messageId: `confirmation-${reservation.id}`,
          reservationId: reservation.id,
          guestEmail: reservation.guest.email,
          roomNumber: reservation.room.number,
          checkIn: reservation.stay.checkIn.toISOString().slice(0, 10),
          checkOut: reservation.stay.checkOut.toISOString().slice(0, 10),
        })]);
      await client.query('COMMIT');
      this.#pendingCount++;
      return { outcome: 'Accepted', reservationId: reservation.id, notificationFailed: false };
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      if (error?.code === '23P01') throw new OverlapRejected();
      if (error?.code === '23505') {
        const existing = await this.findIdempotency(key);
        if (!existing) throw error;
        if (existing.requestHash !== requestHash) throw new IdempotencyKeyMismatch();
        throw new IdempotencyKeyConflict(existing.answer);
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async updateIdempotencyAnswer(key, answer) {
    await this.#pool.query(
      'UPDATE idempotency_keys SET outcome = $2, reservation_id = $3, notification_failed = $4 WHERE key = $1',
      [key, answer.outcome, answer.reservationId, answer.notificationFailed]);
  }

  async prepareReservation(reservation, transactionId) {
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO reservations
         (id, guest_name, guest_email, room, check_in, check_out, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [reservation.id, reservation.guest.name, reservation.guest.email, reservation.room.number,
          reservation.stay.checkIn.toISOString().slice(0, 10), reservation.stay.checkOut.toISOString().slice(0, 10), reservation.status]);
      await client.query(
        `INSERT INTO outbox (id, type, payload, published)
         VALUES ($1, 'booking-confirmation', $2::jsonb, false)
         ON CONFLICT (id) DO NOTHING`,
        [`confirmation-${reservation.id}`, JSON.stringify({
          messageId: `confirmation-${reservation.id}`,
          reservationId: reservation.id,
          guestEmail: reservation.guest.email,
          roomNumber: reservation.room.number,
          checkIn: reservation.stay.checkIn.toISOString().slice(0, 10),
          checkOut: reservation.stay.checkOut.toISOString().slice(0, 10),
        })]);
      await client.query(`PREPARE TRANSACTION '${String(transactionId).replace(/'/g, "''")}'`);
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async commitPrepared(transactionId) {
    await this.#pool.query(`COMMIT PREPARED '${String(transactionId).replace(/'/g, "''")}'`);
  }

  async rollbackPrepared(transactionId) {
    await this.#pool.query(`ROLLBACK PREPARED '${String(transactionId).replace(/'/g, "''")}'`);
  }
}
