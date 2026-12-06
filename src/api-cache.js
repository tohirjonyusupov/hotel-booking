// The cache for free-room searches: cache-aside in Redis with a 30-second TTL.
export const ttlSeconds = 30;
export const versionKey = 'availability:version';

export class RedisKeyValueStore {
  #redis;

  constructor(redis) {
    this.#redis = redis;
  }

  get(key) {
    return this.#redis.get(key);
  }

  async set(key, value, seconds) {
    await this.#redis.set(key, value, { expiration: { type: 'EX', value: seconds } });
  }

  async increment(key) {
    await this.#redis.incr(key);
  }
}

export class AvailabilityCache {
  #store;

  constructor(store) {
    this.#store = store;
  }

  async key(checkIn, checkOut) {
    const version = (await this.#store.get(versionKey)) ?? '0';
    return `availability:v${version}:${checkIn}:${checkOut}`;
  }

  get(key) {
    return this.#store.get(key);
  }

  async set(key, roomNumbers) {
    await this.#store.set(key, roomNumbers, ttlSeconds);
  }

  async invalidate() {
    await this.#store.increment(versionKey);
  }
}

export class InMemoryKeyValueStore {
  #values = new Map();

  get(key) {
    return this.#values.get(key) ?? null;
  }

  set(key, value) {
    this.#values.set(key, value);
  }

  increment(key) {
    this.#values.set(key, String(Number(this.#values.get(key) ?? '0') + 1));
  }
}
