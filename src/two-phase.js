export class TwoPhaseCoordinator {
  constructor(decisions = null) {
    this.decisions = decisions;
  }

  async record(transactionId, status) {
    if (this.decisions?.record) await this.decisions.record(transactionId, status);
  }

  async execute(transactionId, participants) {
    await this.record(transactionId, 'Prepared');
    const prepared = [];
    try {
      for (const participant of participants) {
        await participant.prepare?.(transactionId);
        prepared.push(participant);
      }
    } catch (error) {
      for (const participant of prepared.reverse()) {
        try { await participant.rollback?.(transactionId); } catch {}
      }
      await this.record(transactionId, 'Aborted');
      throw error;
    }

    await this.record(transactionId, 'Committed');
    try {
      for (const participant of prepared) await participant.commit?.(transactionId);
      return { transactionId, status: 'Committed' };
    } catch (error) {
      for (const participant of prepared) {
        try { await participant.commit?.(transactionId); } catch {}
      }
      throw error;
    }
  }

  async recover(transactionId) {
    const decision = await this.decisions?.find?.(transactionId);
    if (decision?.status === 'Committed') return 'Committed';
    if (decision?.status === 'Aborted') return 'Aborted';
    return 'Prepared';
  }
}

export class InMemoryCoordinatorDecisions {
  #rows = new Map();
  async record(transactionId, status) { this.#rows.set(transactionId, { transactionId, status }); }
  async find(transactionId) { return this.#rows.get(transactionId) ?? null; }
}

export const PaymentCoordinator = TwoPhaseCoordinator;
export const Coordinator = TwoPhaseCoordinator;
export const TwoPhaseCommitCoordinator = TwoPhaseCoordinator;
