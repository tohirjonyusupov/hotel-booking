// The four counters of GET /stats. Node.js runs one request's code at a time, so ++ is exact.
export class Stats {
  searches = 0;
  databaseQueries = 0;
  cacheHits = 0;
  cacheMisses = 0;
}

// Passes every call on to the real store and counts it: each call is one question to the database.
export class CountingReservationStore {
  #store;
  #stats;

  constructor(store, stats) {
    this.#store = store;
    this.#stats = stats;
  }

  get count() {
    this.#stats.databaseQueries++;
    return this.#store.count;
  }

  nextReservationId() {
    this.#stats.databaseQueries++;
    return this.#store.nextReservationId();
  }

  hasOverlap(room, stay) {
    this.#stats.databaseQueries++;
    return this.#store.hasOverlap(room, stay);
  }

  save(reservation) {
    this.#stats.databaseQueries++;
    return this.#store.save(reservation);
  }

  find(id) {
    this.#stats.databaseQueries++;
    return this.#store.find(id);
  }

  countConfirmed(room, stay) {
    this.#stats.databaseQueries++;
    return this.#store.countConfirmed(room, stay);
  }

  findIdempotency(key) {
    this.#stats.databaseQueries++;
    return this.#store.findIdempotency(key);
  }

  saveIdempotencyAnswer(key, requestHash, answer) {
    this.#stats.databaseQueries++;
    return this.#store.saveIdempotencyAnswer(key, requestHash, answer);
  }

  saveIdempotent(reservation, key, requestHash) {
    this.#stats.databaseQueries++;
    return this.#store.saveIdempotent(reservation, key, requestHash);
  }

  updateIdempotencyAnswer(key, answer) {
    this.#stats.databaseQueries++;
    return this.#store.updateIdempotencyAnswer?.(key, answer);
  }
}