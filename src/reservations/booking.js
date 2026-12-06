import { Confirmation } from '../notifications/index.js';
import { Reservation } from './domain.js';
import { OverlapRejected } from './internal/store.js';

// A pause that lets other requests run while this one waits.
const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

export class BookingResult {
  constructor(outcome, reservationId = null, notificationFailed = false) {
    this.outcome = outcome;
    this.reservationId = reservationId;
    this.notificationFailed = notificationFailed;
  }

  toString() {
    return this.reservationId === null ? this.outcome : `${this.outcome} ${this.reservationId}`;
  }
}

// Owns the booking rule. Uses only the public contracts of Rooms and Notifications.
export class BookingService {
  constructor(rooms, store, notifications, slowStepMs = 0) {
    this.rooms = rooms;
    this.store = store;
    this.notifications = notifications;
    this.slowStepMs = slowStepMs;
  }

  async findFreeRooms(stay) {
    const free = [];
    for (const room of this.rooms) {
      if (!await this.store.hasOverlap(room, stay)) free.push(room);
    }
    return free;
  }

  async reserve(guest, room, stay) {
    if (!stay.isValid()) return new BookingResult('InvalidDates');
    if (await this.store.hasOverlap(room, stay)) return new BookingResult('Unavailable');

    await wait(this.slowStepMs);

    const reservation = new Reservation(await this.store.nextReservationId(), guest, room, stay);
    try {
      await this.store.save(reservation);
    } catch (error) {
      if (error instanceof OverlapRejected) return new BookingResult('Unavailable');
      throw error;
    }

    try {
      const queued = await this.notifications.sendConfirmation(
        new Confirmation(reservation.id, guest.email, room.number, stay.checkIn, stay.checkOut));
      if (queued === false) return new BookingResult('Accepted', reservation.id, true);
    } catch {
      return new BookingResult('Accepted', reservation.id, true);
    }
    return new BookingResult('Accepted', reservation.id);
  }

  async cancel(reservationId) {
    const reservation = await this.store.find(reservationId);
    return reservation?.cancel() ?? false;
  }
}
