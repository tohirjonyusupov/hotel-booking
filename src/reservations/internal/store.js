// What BookingService needs from storage. JavaScript has no interface keyword, so the
// contract is written down here and every store keeps to it:
//
//   count                       how many reservations are saved
//   nextReservationId()         the next id from the store's id source
//   hasOverlap(room, stay)      is a Confirmed reservation already using those nights?
//   save(reservation)           keep this reservation, or refuse an overlap
//   find(id)                    the reservation with that id, or null
//   countConfirmed(room, stay)  how many Confirmed reservations use those nights

export class OverlapRejected extends Error {}

export class InMemoryReservationStore {
  #rows = [];

  get count() {
    return this.#rows.length;
  }

  nextReservationId() {
    return `R${101 + this.count}`;
  }

  hasOverlap(room, stay) {
    return this.#rows.some(row => row.blocks(room, stay));
  }

  save(reservation) {
    if (this.#rows.some(row => row.blocks(reservation.room, reservation.stay))) {
      throw new OverlapRejected();
    }
    this.#rows.push(reservation);
  }

  // Returns null when no reservation has that id.
  find(id) {
    return this.#rows.find(row => row.id === id) ?? null;
  }

  countConfirmed(room, stay) {
    return this.#rows.filter(row => row.blocks(room, stay)).length;
  }
}
