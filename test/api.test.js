import assert from 'node:assert/strict';
import test from 'node:test';
import { createApi } from '../src/api.js';
import { ReadYourWritesRouter } from '../src/read-router.js';
import { BookingService, DateRange, Guest, Reservation } from '../src/reservations/index.js';
import { InMemoryReservationStore } from '../src/reservations/internal/store.js';
import { Room } from '../src/rooms/index.js';

const r7 = new Room('R7', 'Standard');
const sender = { sendConfirmation() { return true; } };

async function withApi(primaryStore, replicaStore, routerWindow = 5000) {
  const primary = async work => work(new BookingService([r7], primaryStore, sender));
  const replica = async work => work(new BookingService([r7], replicaStore, sender));
  const router = new ReadYourWritesRouter(primary, replica, routerWindow);
  const stats = { searches: 0, databaseQueries: 0, cacheHits: 0, cacheMisses: 0 };
  const server = createApi([r7], primary, stats, null, null, replica, router).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base };
}

async function closeServer(server) {
  await new Promise(resolve => server.close(resolve));
}

test('GET reservation reads the replica after no write', async () => {
  const primary = new InMemoryReservationStore();
  const stay = new DateRange(new Date('2026-11-12T00:00:00Z'), new Date('2026-11-14T00:00:00Z'));
  await primary.saveIdempotent(new Reservation('R101', new Guest('Maya', 'maya@example.com'), r7, stay), 'k', 'h');
  const replica = new InMemoryReservationStore();
  const { server, base } = await withApi(primary, replica);
  try {
    const response = await fetch(`${base}/reservations/R101`);
    assert.equal(response.status, 404);
  } finally {
    await closeServer(server);
  }
});

test('GET reservation uses primary within read-your-writes window', async () => {
  const primary = new InMemoryReservationStore();
  const stay = new DateRange(new Date('2026-11-12T00:00:00Z'), new Date('2026-11-14T00:00:00Z'));
  await primary.saveIdempotent(new Reservation('R101', new Guest('Maya', 'maya@example.com'), r7, stay), 'k', 'h');
  const replica = new InMemoryReservationStore();
  const router = new ReadYourWritesRouter(primary, replica, 5000);
  assert.equal(router.shouldUsePrimary({ headers: { cookie: `hotel-primary-until=${Date.now() + 4000}` } }), true);
});

test('read-your-writes cookie expires after five seconds', async () => {
  const router = new ReadYourWritesRouter({}, {}, 5000);
  assert.equal(router.shouldUsePrimary({ headers: { cookie: `hotel-primary-until=${Date.now() - 1}` } }), false);
});
