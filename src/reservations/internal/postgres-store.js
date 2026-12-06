import { Guest, Reservation, ReservationStatus } from '../domain.js';
import { OverlapRejected } from './store.js';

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
    try {
      await this.#pool.query(
        `INSERT INTO reservations
         (id, guest_name, guest_email, room, check_in, check_out, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [reservation.id, reservation.guest.name, reservation.guest.email, reservation.room.number,
          reservation.stay.checkIn.toISOString().slice(0, 10), reservation.stay.checkOut.toISOString().slice(0, 10), reservation.status]);
      this.#pendingCount++;
    } catch (error) {
      if (error?.code === '23P01') throw new OverlapRejected();
      throw error;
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
}
