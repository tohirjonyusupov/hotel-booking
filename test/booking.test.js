// Tests for the booking service after the P06 move into modules.
// Run them from the hotel-booking folder:  node --test
import assert from 'node:assert/strict';
import test from 'node:test';

import { SmsNotificationSender } from '../src/notifications/internal/sms.js';
import { EmailNotificationSender } from '../src/notifications/internal/email.js';
import { QueuedNotificationSender } from '../src/notifications/internal/queued.js';
import { BookingService, DateRange, Guest } from '../src/reservations/index.js';
import { Reservation } from '../src/reservations/domain.js';
import { InMemoryReservationStore } from '../src/reservations/internal/store.js';
import { Room } from '../src/rooms/index.js';
import { retryWithBackoff } from '../src/retry.js';
import { TwoPhaseCoordinator, InMemoryCoordinatorDecisions } from '../src/two-phase.js';
import { TwoPhaseBookingUnitOfWork, InMemoryReservationParticipant, InMemoryPaymentParticipant } from '../src/two-phase-unit.js';
import { InMemoryOutbox, OutboxNotificationSender } from '../src/notifications/internal/outbox.js';
import { OutboxRelay } from '../src/notifications/internal/relay.js';
import { DedupeEmailSender, EmailNotificationSender } from '../src/notifications/internal/email.js';
import { BookingSaga, CardCompany, InMemorySagaStore, SagaStatus } from '../src/saga.js';
import { VersionVector, ConflictRegistry } from '../src/version-vector.js';

const r7 = new Room('R7', 'Standard');
const r8 = new Room('R8', 'Deluxe');
const maya = new Guest('Maya', 'maya@example.com');
const omar = new Guest('Omar', 'omar@example.com');
const nora = new Guest('Nora', 'nora@example.com');

const nov = (checkIn, checkOut) =>
  new DateRange(new Date(Date.UTC(2026, 10, checkIn)), new Date(Date.UTC(2026, 10, checkOut)));

// A stand-in sender for tests: remembers what it would send, or fails on purpose.
class FakeNotificationSender {
  constructor(fail = false) {
    this.fail = fail;
    this.sent = [];
  }

  sendConfirmation(confirmation) {
    if (this.fail) throw new Error('The mail server is down.');
    this.sent.push(confirmation.reservationId);
  }
}

// The only place that builds the service: after the refactoring it takes any sender.
function newService(failingSender = false) {
  const store = new InMemoryReservationStore();
  const sender = new FakeNotificationSender(failingSender);
  return { service: new BookingService([r7, r8], store, sender), store, sender };
}

test('Maya gets R7 when it is free', async () => {
  const { service } = newService();
  assert.equal(String(await service.reserve(maya, r7, nov(12, 14))), 'Accepted R101');
});

test('Omar is refused when a night is shared', async () => {
  const { service, store } = newService();
  await service.reserve(maya, r7, nov(12, 14));
  assert.equal(String(await service.reserve(omar, r7, nov(13, 15))), 'Unavailable');
  assert.equal(store.count, 1);
});

test('Nora can arrive on the day Maya leaves', async () => {
  const { service } = newService();
  await service.reserve(maya, r7, nov(12, 14));
  assert.equal(String(await service.reserve(nora, r7, nov(14, 16))), 'Accepted R102');
});

test('check-out must be after check-in', async () => {
  const { service, store } = newService();
  assert.equal(String(await service.reserve(omar, r8, nov(15, 15))), 'InvalidDates');
  assert.equal(store.count, 0);
});

test('cancelling frees the room again', async () => {
  const { service } = newService();
  await service.reserve(maya, r7, nov(12, 14));
  assert.equal(await service.cancel('R101'), true);
  assert.ok((await service.findFreeRooms(nov(12, 14))).some(room => room.equals(r7)));
});

test('one confirmation per accepted booking', async () => {
  const { service, sender } = newService();
  await service.reserve(maya, r7, nov(12, 14));
  await service.reserve(omar, r7, nov(13, 15));
  await service.reserve(nora, r7, nov(14, 16));
  assert.deepEqual(sender.sent, ['R101', 'R102']);
});

test('a failed confirmation keeps the booking', async () => {
  const { service, store } = newService(true);
  const result = await service.reserve(maya, r7, nov(12, 14));
  assert.equal(String(result), 'Accepted R101');
  assert.equal(result.notificationFailed, true);
  assert.equal(store.count, 1);
});

test('SMS confirmations need no change to BookingService', async () => {
  const sms = new SmsNotificationSender();
  const service = new BookingService([r7, r8], new InMemoryReservationStore(), sms);
  await service.reserve(maya, r7, nov(12, 14));
  assert.equal(sms.sent, 1);
});

test('two simultaneous bookings allow only one accepted result', async () => {
  const { service, store } = newService();
  const serviceWithPause = new BookingService([r7, r8], store, new FakeNotificationSender(), 20);
  const results = await Promise.all([
    serviceWithPause.reserve(maya, r7, nov(12, 14)),
    serviceWithPause.reserve(omar, r7, nov(12, 14)),
  ]);
  assert.deepEqual(results.map(result => result.outcome).sort(), ['Accepted', 'Unavailable']);
  assert.equal(store.count, 1);
});

test('a direct second save for the same room refuses overlap', () => {
  const store = new InMemoryReservationStore();
  store.save(new Reservation('R101', maya, r7, nov(12, 14)));
  assert.throws(() => store.save(new Reservation('R102', omar, r7, nov(12, 14))));
  assert.equal(store.count, 1);
});

// Tests for notification senders
test('QueuedNotificationSender queues notifications', async () => {
  const sender = new QueuedNotificationSender();
  const service = new BookingService([r7, r8], new InMemoryReservationStore(), sender);
  await service.reserve(maya, r7, nov(12, 14));
  assert.equal(sender.queue.length, 1);
});

test('EmailNotificationSender sends an email', async () => {
  const sender = new EmailNotificationSender();
  const service = new BookingService([r7, r8], new InMemoryReservationStore(), sender);
  await service.reserve(maya, r7, nov(12, 14));
  assert.equal(sender.sent.length, 1);
});

test('queued confirmation is handed off without waiting for the mail server', async () => {
  const mail = new EmailNotificationSender(0.1);
  const queue = new QueuedNotificationSender(mail, 10);
  const service = new BookingService([r7, r8], new InMemoryReservationStore(), queue);
  const started = Date.now();
  const result = await service.reserve(maya, r7, nov(12, 14));
  assert.equal(result.outcome, 'Accepted');
  assert.ok(Date.now() - started < 100);
});

test('a bounded queue refuses work and reports it', () => {
  const mail = new EmailNotificationSender(1);
  const queue = new QueuedNotificationSender(mail, 1);
  assert.equal(queue.sendConfirmation({ reservationId: 'R101' }), true);
  assert.equal(queue.sendConfirmation({ reservationId: 'R102' }), true);
  assert.equal(queue.sendConfirmation({ reservationId: 'R103' }), false);
  assert.equal(queue.counters.refused, 1);
});

test('draining waits for queued mail work', async () => {
  const mail = new EmailNotificationSender(0.02);
  const queue = new QueuedNotificationSender(mail, 10);
  queue.sendConfirmation({ reservationId: 'R101' });
  await queue.drain();
  assert.equal(queue.counters.working, 0);
  assert.equal(queue.counters.completed, 1);
});

test('Maya retry with the same key gets the first booking instead of 409', async () => {
  const { service, store } = newService();
  const hash = 'maya-r7-key-request';
  const first = await service.reserve(maya, r7, nov(12, 14), 'maya-key', hash);
  const retry = await service.reserve(maya, r7, nov(12, 14), 'maya-key', hash);
  assert.equal(String(first), 'Accepted R101');
  assert.equal(String(retry), 'Accepted R101');
  assert.equal(store.count, 1);
});

test('reusing a key for a different request is reported', async () => {
  const { service } = newService();
  await service.reserve(maya, r7, nov(12, 14), 'shared-key', 'request-a');
  await assert.rejects(
    () => service.reserve(omar, r8, nov(12, 14), 'shared-key', 'request-b'),
    error => error?.constructor?.name === 'IdempotencyKeyMismatch');
});

test('two-phase commit commits both reservation and payment', async () => {
  const coordinator = new TwoPhaseCoordinator(new InMemoryCoordinatorDecisions());
  const reservation = new InMemoryReservationParticipant();
  const payment = new InMemoryPaymentParticipant();
  const work = new TwoPhaseBookingUnitOfWork(coordinator, reservation, payment);
  const result = await work.execute('tx-1', { id: 'R101' }, { amount: 100 });
  assert.equal(result.status, 'Committed');
  assert.equal(reservation.commits, 1);
  assert.equal(payment.commits, 1);
});

test('two-phase prepare failure rolls back both', async () => {
  const coordinator = new TwoPhaseCoordinator(new InMemoryCoordinatorDecisions());
  const reservation = new InMemoryReservationParticipant();
  const payment = new InMemoryPaymentParticipant();
  payment.prepare = async () => { throw new Error('payment refused'); };
  const work = new TwoPhaseBookingUnitOfWork(coordinator, reservation, payment);
  await assert.rejects(() => work.execute('tx-2', { id: 'R102' }, { amount: 0 }), /payment refused/);
  assert.equal(reservation.rollbacks, 1);
});

test('coordinator decision is durable and recoverable', async () => {
  const decisions = new InMemoryCoordinatorDecisions();
  const coordinator = new TwoPhaseCoordinator(decisions);
  await coordinator.execute('tx-3', []);
  assert.equal(await coordinator.recover('tx-3'), 'Committed');
});

test('coordinator records aborted decisions', async () => {
  const decisions = new InMemoryCoordinatorDecisions();
  const coordinator = new TwoPhaseCoordinator(decisions);
  await assert.rejects(() => coordinator.execute('tx-4', [{
    prepare: async () => { throw new Error('no promise'); },
  }]), /no promise/);
  assert.equal(await coordinator.recover('tx-4'), 'Aborted');
});

test('retry helper stops at its deadline', async () => {
  let attempts = 0;
  await assert.rejects(() => retryWithBackoff(async () => {
    attempts++;
    throw new Error('temporary');
  }, { baseMilliseconds: 1, maxMilliseconds: 3, deadlineMilliseconds: 15 }), /temporary/);
  assert.ok(attempts >= 1);
});

test('outbox relay publishes once and email dedupe skips repeat', async () => {
  const outbox = new InMemoryOutbox();
  const mail = new DedupeEmailSender(new EmailNotificationSender());
  const relay = new OutboxRelay(outbox, mail);
  const sender = new OutboxNotificationSender(outbox);
  await sender.sendConfirmation({ reservationId: 'R101', guestEmail: 'maya@example.com' });
  assert.equal(await relay.relayAll(), 1);
  assert.equal(await relay.relayAll(), 0);
  assert.equal(mail.delegate.sentCount, 1);
});

test('declined card releases held room', async () => {
  const store = new InMemorySagaStore();
  const saga = new BookingSaga(store, new CardCompany(true));
  const stay = nov(12, 14);
  const reservation = new Reservation('R101', maya, r7, stay);
  const result = await saga.run('saga-1', reservation, 100);
  assert.equal(result.status, SagaStatus.Declined);
  assert.equal(store.held.has('R101'), false);
});

test('crash after charge leaves saga pending and recovery refunds', async () => {
  const store = new InMemorySagaStore();
  const cards = new CardCompany(false);
  const saga = new BookingSaga(store, cards, true);
  const reservation = new Reservation('R101', maya, r7, nov(12, 14));
  await assert.rejects(() => saga.run('saga-2', reservation, 100), /Crash after charge/);
  assert.equal((await store.find('saga-2')).status, SagaStatus.RefundRequired);
  cards.refundRefused = true;
  const refused = await saga.recover('saga-2');
  assert.equal(refused.status, SagaStatus.RefundRequired);
});

test('version vector accepts, refuses, and keeps clashes', () => {
  const registry = new ConflictRegistry();
  const first = new VersionVector({ paris: 0 }).increment('paris');
  assert.equal(registry.apply('req-1', 'paris', first, 'R7').outcome, 'Accepted');
  assert.equal(registry.apply('req-2', 'london', new VersionVector({ london: 0 }), 'R7').outcome, 'Refused');
  const london = new VersionVector({ london: 1 });
  const parisCounter = new VersionVector({ paris: 1 });
  assert.equal(registry.apply('req-3', 'london', london, 'R7', parisCounter).outcome, 'Clash');
  assert.equal(registry.clashes.length, 3);
});
