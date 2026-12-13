import { PaymentStatus } from '../index.js';

// Simulated: no card and no network. A positive amount is Paid; anything else is Declined.
export class SimulatedPaymentService {
  constructor() {
    this.prepared = new Map();
    this.commits = 0;
    this.rollbacks = 0;
  }

  takeDeposit(reservationId, amount) {
    return amount > 0 ? PaymentStatus.Paid : PaymentStatus.Declined;
  }

  async prepare(transactionId, reservationId, amount) {
    this.prepared.set(transactionId, { reservationId, amount });
  }

  async commit(transactionId) {
    this.commits++;
    this.prepared.delete(transactionId);
  }

  async rollback(transactionId) {
    this.rollbacks++;
    this.prepared.delete(transactionId);
  }
}
