import { Guest, Reservation, ReservationStatus } from '../domain.js';

export class PostgresReservationStore {
  #pool;
  #rooms;
  #pending = [];

  constructor(pool, rooms) {
    this.#pool = pool;
    this.#rooms = rooms;
  }

  get count() {
    return this.#pendingCount;
  }

  #pendingCount = 0;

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
    this.#pending.push(reservation);
    this.#pendingCount++;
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
        `INSERT INTO reservations
         (id, guest_name, guest_email, room, check_in, check_out, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status`,
        [reservation.id, reservation.guest.name, reservation.guest.email, reservation.room.number,
          reservation.stay.checkIn.toISOString().slice(0, 10), reservation.stay.checkOut.toISOString().slice(0, 10), reservation.status]);
    }
  }
}
