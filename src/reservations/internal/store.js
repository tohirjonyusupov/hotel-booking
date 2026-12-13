// What BookingService needs from storage. JavaScript has no interface keyword, so the
// contract is written down here and every store keeps to it:
//
//   count                         how many reservations are saved
//   nextReservationId()           the next id from the store's id source
//   hasOverlap(room, stay)        is a Confirmed reservation already using those nights?
//   save(reservation)             keep this reservation, or refuse an overlap
//   saveIdempotent(reservation, key, requestHash)  keep booking and key transactionally
//   saveIdempotencyAnswer(key, requestHash, answer) claim a key for a non-booking result
//   findIdempotency(key)          the first result for a key, or null
//   find(id)                      the reservation with that id, or null
//   countConfirmed(room, stay)    how many Confirmed reservations use those nights

export class OverlapRejected extends Error {}
export class IdempotencyKeyMismatch extends Error {
  constructor() {
    super('The idempotency key was reused with a different request.');
  }
}

export class IdempotencyKeyConflict extends Error {
  constructor(answer) {
    super('The idempotency key has already been claimed.');
    this.answer = answer;
  }
}

export class InMemoryReservationStore {
  #rows = [];
  #idempotency = new Map();

  get count() {
    return this.#rows.length;
  }

  nextReservationId() {
    return `R${101 + this.count}`;
  }

  hasOverlap(room, stay) {
    return this.#rows.some(row => row.blocks(room, stay));
  }

  findIdempotency(key) {
    return this.#idempotency.get(key) ?? null;
  }

  async saveIdempotencyAnswer(key, requestHash, answer) {
    const first = this.#idempotency.get(key);
    if (first) {
      if (first.requestHash !== requestHash) throw new IdempotencyKeyMismatch();
      return first.answer;
    }
    const record = {
      requestHash,
      answer: { outcome: answer.outcome, reservationId: answer.reservationId, notificationFailed: answer.notificationFailed },
    };
    this.#idempotency.set(key, record);
    return record.answer;
  }

  save(reservation) {
    if (this.#rows.some(row => row.blocks(reservation.room, reservation.stay))) {
      throw new OverlapRejected();
    }
    this.#rows.push(reservation);
  }

  async saveIdempotent(reservation, key, requestHash) {
    const first = this.#idempotency.get(key);
    if (first) {
      if (first.requestHash !== requestHash) throw new IdempotencyKeyMismatch();
      return first.answer;
    }
    this.save(reservation);
    const answer = { outcome: 'Accepted', reservationId: reservation.id, notificationFailed: false };
    this.#idempotency.set(key, { requestHash, answer });
    return answer;
  }

  // Returns null when no reservation has that id.
  find(id) {
    return this.#rows.find(row => row.id === id) ?? null;
  }

  countConfirmed(room, stay) {
    return this.#rows.filter(row => row.blocks(room, stay)).length;
  }

  updateIdempotencyAnswer(key, answer) {
    const first = this.#idempotency.get(key);
    if (first) first.answer = { ...first.answer, ...answer };
  }
}
