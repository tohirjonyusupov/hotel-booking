// Reservations: who has which room for which nights. Owns the booking rule.
// This file is the module's public contract.
export { BookingResult, BookingService, createIdempotencyHash } from './booking.js';
export { DateRange, Guest, Reservation, ReservationStatus } from './domain.js';
export { OverlapRejected, IdempotencyKeyMismatch, IdempotencyKeyConflict } from './internal/store.js';
