// Notifications: telling guests what happened. This file is the module's public contract.
//
// A notification sender keeps one async contract (JavaScript has no interface keyword):
//
//   sendConfirmation(confirmation)   queue or send this guest's confirmation,
//                                    or throw/return false when it cannot be accepted

// Notifications' own message: it no longer needs the Reservation class.
export class Confirmation {
  constructor(reservationId, guestEmail, roomNumber, checkIn, checkOut) {
    Object.assign(this, { reservationId, guestEmail, roomNumber, checkIn, checkOut });
    Object.freeze(this);
  }
}

// Expose outbox, relay, and idempotent email contracts publicly.
export { InMemoryOutbox, OutboxNotificationSender } from './internal/outbox.js';
export { OutboxRelay, PostgresOutbox, PostgresHandledEmails } from './internal/relay.js';
export { EmailNotificationSender, IdempotentEmailNotificationSender, DedupeEmailSender } from './internal/email.js';
