// Starts the hotel booking HTTP API.
import pg from 'pg';
import { pathToFileURL } from 'node:url';
import { createApi } from './src/api.js';
import { Stats, CountingReservationStore } from './src/stats.js';
import { EmailNotificationSender } from './src/notifications/internal/email.js';
import { QueuedNotificationSender } from './src/notifications/internal/queued.js';
import { BookingService } from './src/reservations/index.js';
import { InMemoryReservationStore } from './src/reservations/internal/store.js';
import { PostgresReservationStore } from './src/reservations/internal/postgres-store.js';
import { Room } from './src/rooms/index.js';
import { InMemoryRoomCatalog } from './src/rooms/internal/catalog.js';
import { PostgresRoomCatalog } from './src/rooms/internal/postgres-catalog.js';
import { createClient } from 'redis';
import { AvailabilityCache, InMemoryKeyValueStore, RedisKeyValueStore } from './src/api-cache.js';
import { ReadYourWritesRouter } from './src/read-router.js';
import { CardCompany, PostgresSagaStore, recoverPendingSagas } from './src/saga.js';
import { PostgresOutbox, PostgresHandledEmails, OutboxRelay } from './src/notifications/internal/relay.js';

export async function runApi() {
  const pool = new pg.Pool({
    host: 'localhost',
    port: Number(process.env.HOTEL_DB_PORT ?? 5432),
    database: 'hotel',
    user: 'hotel',
    password: 'hotel',
  });
  const replicaPool = new pg.Pool({
    host: 'localhost',
    port: Number(process.env.HOTEL_REPLICA_DB_PORT ?? 5433),
    database: 'hotel',
    user: 'hotel',
    password: 'hotel',
  });
  const paymentsPool = new pg.Pool({
    host: 'localhost',
    port: Number(process.env.HOTEL_PAYMENTS_DB_PORT ?? 5434),
    database: 'payments',
    user: 'hotel',
    password: 'hotel',
  });

  let rooms;
  let usePostgres = true;
  try {
    rooms = await new PostgresRoomCatalog(pool).all();
  } catch {
    usePostgres = false;
    rooms = new InMemoryRoomCatalog([
      new Room('R7', 'Standard'),
      new Room('R8', 'Deluxe'),
    ]).all();
  }

  const stats = new Stats();
  let cache;
  try {
    const redis = await createClient({
      socket: {
        host: 'localhost',
        port: Number(process.env.HOTEL_REDIS_PORT ?? 6379),
        reconnectStrategy: false,
      },
    })
      .on('error', error => console.error(error.message))
      .connect();
    cache = new AvailabilityCache(new RedisKeyValueStore(redis));
  } catch {
    cache = new AvailabilityCache(new InMemoryKeyValueStore());
  }

  const email = new EmailNotificationSender();
  const memoryStore = new InMemoryReservationStore();
  const slowStepMs = Number(process.env.HOTEL_SLOW_STEP ?? 0);
  const unitOfWork = async work => {
    if (!usePostgres) {
      const store = memoryStore;
      const service = new BookingService(rooms, new CountingReservationStore(store, stats), email, slowStepMs);
      const result = await work(service);
      return result;
    }

    const store = new PostgresReservationStore(pool, rooms);
    const countedStore = new CountingReservationStore(store, stats);
    const result = await work(new BookingService(rooms, countedStore, email, slowStepMs));
    await store.saveChanges();
    return result;
  };

  const replicaUnitOfWork = async work => {
    if (!usePostgres) {
      const store = memoryStore;
      return await work(new BookingService(rooms, new CountingReservationStore(store, stats), email, slowStepMs));
    }
    const store = new PostgresReservationStore(replicaPool, rooms);
    const countedStore = new CountingReservationStore(store, stats);
    try {
      return await work(new BookingService(rooms, countedStore, email, slowStepMs));
    } catch (error) {
      // A stopped replica is a read availability issue; fall back to the source of truth.
      return await unitOfWork(work);
    }
  };

  const cardCompany = new CardCompany(process.env.HOTEL_CARD_DECLINE === '1');
  cardCompany.refundRefused = process.env.HOTEL_REFUND_REFUSED === '1';
  if (usePostgres) {
    const sagaStore = new PostgresSagaStore(pool);
    await recoverPendingSagas(sagaStore, cardCompany);
  }

  const readRouter = new ReadYourWritesRouter(unitOfWork, replicaUnitOfWork);
  const app = createApi(rooms, unitOfWork, stats, cache, null, replicaUnitOfWork, readRouter);
  const port = Number(process.env.HOTEL_PORT ?? 5080);
  return app.listen(port, 'localhost', () => {
    console.log(`Listening on http://localhost:${port}`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runApi().catch(error => {
    console.error(error);
    process.exit(1);
  });
}
