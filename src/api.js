// src/api.js
// The HTTP API: turns HTTP requests into BookingService calls and back.
import fs from 'node:fs';
import express from 'express';
import { DateRange, Guest, createIdempotencyHash, IdempotencyKeyMismatch } from './reservations/index.js';
export { Stats, CountingReservationStore } from './stats.js';

const fields = ['guestName', 'guestEmail', 'room', 'checkIn', 'checkOut'];
const bodyDetail = 'The body must be JSON with guestName, guestEmail, room, checkIn and checkOut.';
const dateDetail = 'checkIn and checkOut must be dates such as 2026-11-12.';

const problem = (response, status, title, detail) =>
  response.status(status).type('application/problem+json').send(JSON.stringify({ title, status, detail }));

function parseDate(text) {
  if (typeof text !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(text)) return null;
  const day = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text) ? day : null;
}

function toHttp(response, result) {
  if (result.outcome === 'Accepted') {
    return response.status(201).json({
      id: result.reservationId,
      status: 'Confirmed',
      notificationFailed: result.notificationFailed,
    });
  }
  if (result.outcome === 'Unavailable') {
    return problem(response, 409, 'Unavailable', 'The room is booked for at least one night of this stay.');
  }
  return problem(response, 400, 'InvalidDates', 'checkOut must be after checkIn.');
}

export function createApi(rooms, unitOfWork, stats, cache, queue = null, replicaUnitOfWork = null, readRouter = null) {
  const app = express();
  app.use(express.json());

  app.get('/openapi.yaml', (request, response) => {
    response.type('application/yaml').send(fs.readFileSync('docs/openapi.yaml', 'utf8'));
  });

  app.get('/stats', (request, response) => {
    const { searches, databaseQueries, cacheHits, cacheMisses } = stats;
    const queueStats = queue?.counters ?? { queued: 0, working: 0, completed: 0, refused: 0 };
    response.json({ searches, databaseQueries, cacheHits, cacheMisses, ...queueStats });
  });

  app.get('/rooms/availability', async (request, response) => {
    const { checkIn, checkOut, limit = '20', after = '' } = request.query;
    const start = parseDate(checkIn);
    const end = parseDate(checkOut);
    if (!start || !end) return problem(response, 400, 'InvalidDates', dateDetail);
    const stay = new DateRange(start, end);
    if (!stay.isValid()) return problem(response, 400, 'InvalidDates', 'checkOut must be after checkIn.');
    if (typeof limit !== 'string' || !/^[0-9]{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100) {
      return problem(response, 400, 'InvalidRequest', 'limit must be a whole number from 1 to 100.');
    }

    stats.searches++;
    let free;
    let key = null;
    if (cache) {
      try {
        key = await cache.key(checkIn, checkOut);
        const cached = await cache.get(key);
        if (cached !== null) {
          stats.cacheHits++;
          const numbers = cached.split(',');
          free = rooms.filter(room => numbers.includes(room.number));
        } else {
          stats.cacheMisses++;
        }
      } catch {
        stats.cacheMisses++;
      }
    }
    if (!free) {
      free = await unitOfWork(service => service.findFreeRooms(stay));
      if (cache && key) {
        try {
          await cache.set(key, free.map(room => room.number).sort().join(','));
        } catch {
          // PostgreSQL remains the source of truth if Redis is unavailable.
        }
      }
    }
    const rest = free.filter(room => room.number > after).sort((a, b) => (a.number < b.number ? -1 : 1));
    const page = rest.slice(0, Number(limit));
    const result = {
      checkIn,
      checkOut,
      rooms: page.map(room => ({ number: room.number, type: room.type })),
      next: rest.length > page.length ? page.at(-1).number : null,
    };
    response.json(result);
  });

  app.get('/reservations/:id', async (request, response) => {
    let route = readRouter?.route?.(request) ?? unitOfWork;
    if (route === 'primary') route = unitOfWork;
    if (route === 'replica') route = replicaUnitOfWork ?? unitOfWork;
    if (route === true) route = unitOfWork;
    if (route === false) route = replicaUnitOfWork ?? unitOfWork;
    if (typeof route !== 'function') route = replicaUnitOfWork ?? unitOfWork;

    const reservation = await route(service => service.findReservation(request.params.id));
    if (!reservation) return problem(response, 404, 'NotFound', `There is no reservation ${request.params.id}.`);
    response.json({
      id: reservation.id,
      guestName: reservation.guest.name,
      guestEmail: reservation.guest.email,
      room: reservation.room.number,
      checkIn: reservation.stay.checkIn.toISOString().slice(0, 10),
      checkOut: reservation.stay.checkOut.toISOString().slice(0, 10),
      status: reservation.status,
    });
  });

  app.post('/reservations', async (request, response) => {
    const body = request.body;
    if (typeof body !== 'object' || body === null || !fields.every(field => typeof body[field] === 'string' && body[field] !== '')) {
      return problem(response, 400, 'InvalidRequest', bodyDetail);
    }
    const start = parseDate(body.checkIn);
    const end = parseDate(body.checkOut);
    if (!start || !end) return problem(response, 400, 'InvalidDates', dateDetail);
    const room = rooms.find(candidate => candidate.number === body.room);
    if (!room) return problem(response, 400, 'UnknownRoom', `There is no room ${body.room}.`);

    const idempotencyKey = request.get('Idempotency-Key')?.trim() || null;
    const requestHash = createIdempotencyHash({
      guestName: body.guestName,
      guestEmail: body.guestEmail,
      room: body.room,
      checkIn: body.checkIn,
      checkOut: body.checkOut,
    });

    let result;
    try {
      result = await unitOfWork(service =>
        service.reserve(new Guest(body.guestName, body.guestEmail), room, new DateRange(start, end),
          idempotencyKey, requestHash));
    } catch (error) {
      if (error instanceof IdempotencyKeyMismatch) {
        return problem(response, 422, 'IdempotencyKeyMismatch', 'The idempotency key was reused with a different request.');
      }
      throw error;
    }
    if (result.outcome === 'Accepted') {
      readRouter?.markWrite?.(response);
      if (cache) {
        try { await cache.invalidate(); } catch { /* PostgreSQL remains the source of truth. */ }
      }
    }
    toHttp(response, result);
  });

  app.delete('/reservations/:id', async (request, response) => {
    const cancelled = await unitOfWork(service => service.cancel(request.params.id));
    if (!cancelled) return problem(response, 404, 'NotFound', `There is no confirmed reservation ${request.params.id}.`);
    readRouter?.markWrite?.(response);
    if (cache) {
      try { await cache.invalidate(); } catch { /* PostgreSQL remains the source of truth. */ }
    }
    response.status(204).end();
  });

  app.use((error, request, response, next) => {
    if (error?.type === 'entity.parse.failed') return problem(response, 400, 'InvalidRequest', bodyDetail);
    next(error);
  });

  return app;
}