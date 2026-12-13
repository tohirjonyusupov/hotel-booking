export const SagaStatus = Object.freeze({
  Pending: 'Pending', Holding: 'Holding', Charging: 'Charging', Confirmed: 'Confirmed',
  Compensating: 'Compensating', RefundRequired: 'RefundRequired', Cancelled: 'Cancelled', Declined: 'Declined',
});

export class CardCompany {
  constructor(decline = false) { this.decline = decline; this.charges = new Map(); this.refunds = []; }

  charge(reservationId, amount) {
    if (this.decline || amount <= 0) return { outcome: 'Declined', reservationId };
    this.charges.set(reservationId, amount);
    return { outcome: 'Charged', reservationId };
  }

  refund(reservationId) {
    if (this.refundRefused) return { outcome: 'RefundRequired', reservationId };
    this.refunds.push(reservationId);
    return { outcome: 'Refunded', reservationId };
  }
}

export class BookingSaga {
  constructor(store, cardCompany, crashAfterCharge = false) {
    this.store = store;
    this.cardCompany = cardCompany;
    this.crashAfterCharge = crashAfterCharge;
  }

  async run(sagaId, reservation, amount = 100) {
    await this.store.record?.(sagaId, SagaStatus.Holding, reservation.id);
    await this.store.hold?.(reservation);

    await this.store.record?.(sagaId, SagaStatus.Charging, reservation.id);
    const charge = this.cardCompany.charge(reservation.id, amount);
    if (this.crashAfterCharge) {
      await this.store.record?.(sagaId, SagaStatus.RefundRequired, reservation.id);
      throw new Error('Crash after charge');
    }
    if (charge.outcome === 'Declined') {
      await this.store.record?.(sagaId, SagaStatus.Compensating, reservation.id);
      await this.store.release?.(reservation);
      await this.store.record?.(sagaId, SagaStatus.Declined, reservation.id);
      return { sagaId, status: SagaStatus.Declined, reservationId: reservation.id };
    }

    await this.store.confirm?.(reservation);
    await this.store.record?.(sagaId, SagaStatus.Confirmed, reservation.id);
    return { sagaId, status: SagaStatus.Confirmed, reservationId: reservation.id };
  }

  async recover(sagaId) {
    const run = await this.store.find?.(sagaId);
    if (!run) return null;
    if (run.status === SagaStatus.RefundRequired) {
      const refund = this.cardCompany.refund(run.reservationId);
      if (refund.outcome === 'RefundRequired') {
        await this.store.record?.(sagaId, SagaStatus.RefundRequired, run.reservationId);
        return { sagaId, status: SagaStatus.RefundRequired, reservationId: run.reservationId };
      }
      await this.store.release?.(run.reservation);
      await this.store.record?.(sagaId, SagaStatus.Cancelled, run.reservationId);
      return { sagaId, status: SagaStatus.Cancelled, reservationId: run.reservationId };
    }
    return run;
  }
}

export class InMemorySagaStore {
  constructor() { this.runs = new Map(); this.held = new Map(); this.confirmed = new Map(); }
  async record(sagaId, status, reservationId) { this.runs.set(sagaId, { sagaId, status, reservationId }); }
  async find(sagaId) { return this.runs.get(sagaId) ?? null; }
  async hold(reservation) { this.held.set(reservation.id, reservation); }
  async confirm(reservation) { this.confirmed.set(reservation.id, reservation); this.held.delete(reservation.id); }
  async release(reservation) { this.held.delete(reservation.id); }
}

export class PostgresSagaStore {
  constructor(pool) { this.pool = pool; }
  async record(sagaId, status, reservationId, cardAction = null, error = null) {
    await this.pool.query(
      `INSERT INTO saga_runs (saga_id, status, reservation_id, card_action, error, updated_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (saga_id) DO UPDATE SET status = EXCLUDED.status,
         reservation_id = EXCLUDED.reservation_id, card_action = EXCLUDED.card_action,
         error = EXCLUDED.error, updated_at = now()`,
      [sagaId, status, reservationId, cardAction, error]);
  }
  async find(sagaId) {
    const result = await this.pool.query('SELECT * FROM saga_runs WHERE saga_id = $1', [sagaId]);
    return result.rows[0] ?? null;
  }
  async listPending() {
    const result = await this.pool.query("SELECT * FROM saga_runs WHERE status IN ('Pending','Holding','Charging','RefundRequired')");
    return result.rows;
  }
  async hold(reservation) {}
  async confirm(reservation) {}
  async release(reservation) {}
}

export async function recoverPendingSagas(store, cardCompany) {
  if (!store.listPending) return [];
  const runs = await store.listPending();
  const results = [];
  for (const run of runs) {
    const saga = new BookingSaga(store, cardCompany);
    results.push(await saga.recover(run.saga_id));
  }
  return results;
}

export const Saga = BookingSaga;
export const CardCompanySimulator = CardCompany;
