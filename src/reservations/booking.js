import crypto from 'node:crypto';
import { Confirmation } from '../notifications/index.js';
import { Reservation } from './domain.js';
import { OverlapRejected, IdempotencyKeyMismatch } from './internal/store.js';

export function createIdempotencyHash(request) {
  return crypto.createHash('sha256').update(JSON.stringify(request)).digest('hex');
}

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

  async reserve(guest, room, stay, idempotencyKey = null, requestHash = null) {
    if (idempotencyKey && typeof idempotencyKey === 'object') {
      requestHash = idempotencyKey.requestHash ?? null;
      idempotencyKey = idempotencyKey.key ?? null;
    }

    if (idempotencyKey) {
      const first = await this.store.findIdempotency(idempotencyKey);
      if (first) {
        if (first.requestHash !== requestHash) throw new IdempotencyKeyMismatch();
        return new BookingResult(first.answer.outcome, first.answer.reservationId, first.answer.notificationFailed);
      }
    }

    if (!stay.isValid()) {
      const result = new BookingResult('InvalidDates');
      if (idempotencyKey) await this.store.saveIdempotencyAnswer(idempotencyKey, requestHash, result);
      return result;
    }
    if (await this.store.hasOverlap(room, stay)) {
      const result = new BookingResult('Unavailable');
      if (idempotencyKey) {
        try {
          await this.store.saveIdempotencyAnswer(idempotencyKey, requestHash, result);
        } catch (error) {
          if (error instanceof IdempotencyKeyMismatch) throw error;
          if (error.answer) return new BookingResult(error.answer.outcome, error.answer.reservationId, error.answer.notificationFailed);
          throw error;
        }
      }
      return result;
    }

    await wait(this.slowStepMs);

    const reservation = new Reservation(await this.store.nextReservationId(), guest, room, stay);
    try {
      if (idempotencyKey) {
        await this.store.saveIdempotent(reservation, idempotencyKey, requestHash);
      } else {
        await this.store.save(reservation);
      }
    } catch (error) {
      if (error instanceof OverlapRejected) {
        const result = new BookingResult('Unavailable');
        if (idempotencyKey) {
          try { await this.store.saveIdempotencyAnswer(idempotencyKey, requestHash, result); }
          catch (answerError) {
            if (answerError instanceof IdempotencyKeyMismatch) throw answerError;
            if (answerError.answer) return new BookingResult(answerError.answer.outcome, answerError.answer.reservationId, answerError.answer.notificationFailed);
          }
        }
        return result;
      }
      if (error instanceof IdempotencyKeyMismatch) throw error;
      if (error.answer) return new BookingResult(error.answer.outcome, error.answer.reservationId, error.answer.notificationFailed);
      throw error;
    }

    try {
      const queued = await this.notifications.sendConfirmation(
        new Confirmation(reservation.id, guest.email, room.number, stay.checkIn, stay.checkOut));
      if (queued === false) {
        const result = new BookingResult('Accepted', reservation.id, true);
        if (idempotencyKey) await this.store.updateIdempotencyAnswer?.(idempotencyKey, result);
        return result;
      }
    } catch {
      const result = new BookingResult('Accepted', reservation.id, true);
      if (idempotencyKey) await this.store.updateIdempotencyAnswer?.(idempotencyKey, result);
      return result;
    }
    return new BookingResult('Accepted', reservation.id);
  }

  async findReservation(reservationId) {
    return await this.store.find(reservationId);
  }

  async cancel(reservationId) {
    const reservation = await this.store.find(reservationId);
    return reservation?.cancel() ?? false;
  }
}
