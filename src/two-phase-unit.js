import pg from 'pg';
import { TwoPhaseCoordinator, InMemoryCoordinatorDecisions } from './two-phase.js';

export class PostgresCoordinatorDecisions {
  constructor(pool) { this.pool = pool; }
  async record(transactionId, status) {
    await this.pool.query(
      `INSERT INTO coordinator_decisions (transaction_id, status, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (transaction_id) DO UPDATE SET status = EXCLUDED.status, updated_at = now()`,
      [transactionId, status]);
  }
  async find(transactionId) {
    const result = await this.pool.query('SELECT transaction_id, status FROM coordinator_decisions WHERE transaction_id = $1', [transactionId]);
    return result.rows[0] ? { transactionId: result.rows[0].transaction_id, status: result.rows[0].status } : null;
  }
}

export class InMemoryPaymentParticipant {
  constructor() { this.prepared = new Map(); this.commits = 0; this.rollbacks = 0; }
  async prepare(transactionId, job = null) { this.prepared.set(transactionId, job); }
  async commit(transactionId) { this.commits++; this.prepared.delete(transactionId); }
  async rollback(transactionId) { this.rollbacks++; this.prepared.delete(transactionId); }
}

export class InMemoryReservationParticipant {
  constructor() { this.prepared = new Map(); this.commits = 0; this.rollbacks = 0; }
  async prepare(transactionId, job = null) { this.prepared.set(transactionId, job); }
  async commit(transactionId) { this.commits++; this.prepared.delete(transactionId); }
  async rollback(transactionId) { this.rollbacks++; this.prepared.delete(transactionId); }
}

export class TwoPhaseBookingUnitOfWork {
  constructor(coordinator, reservationParticipant, paymentParticipant) {
    this.coordinator = coordinator;
    this.reservationParticipant = reservationParticipant;
    this.paymentParticipant = paymentParticipant;
  }

  async execute(transactionId, reservationJob, paymentJob) {
    this.reservationParticipant.pendingJob = reservationJob;
    this.paymentParticipant.pendingJob = paymentJob;
    return await this.coordinator.execute(transactionId, [
      { prepare: id => this.reservationParticipant.prepare(id, reservationJob), commit: id => this.reservationParticipant.commit(id), rollback: id => this.reservationParticipant.rollback(id) },
      { prepare: id => this.paymentParticipant.prepare(id, paymentJob), commit: id => this.paymentParticipant.commit(id), rollback: id => this.paymentParticipant.rollback(id) },
    ]);
  }
}

export class PostgresTwoPhaseUnitOfWork extends TwoPhaseBookingUnitOfWork {
  constructor(primaryPool, paymentsPool, decisionsPool = primaryPool) {
    super(
      new TwoPhaseCoordinator(new PostgresCoordinatorDecisions(decisionsPool)),
      null,
      null);
  }
}

export const TwoPhaseUnitOfWork = TwoPhaseBookingUnitOfWork;
export const BookingTwoPhaseUnitOfWork = TwoPhaseBookingUnitOfWork;
