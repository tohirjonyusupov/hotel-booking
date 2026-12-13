export class InMemoryOutbox {
  constructor() { this.messages = new Map(); }

  async add(message) {
    const id = message.id ?? `outbox-${this.messages.size + 1}`;
    this.messages.set(id, { ...message, id, published: false });
    return id;
  }

  async unpublished() {
    return [...this.messages.values()].filter(message => !message.published);
  }

  async published(id) {
    const message = this.messages.get(id);
    if (message) message.published = true;
  }
}

export class OutboxNotificationSender {
  constructor(outbox) { this.outbox = outbox; }

  async sendConfirmation(confirmation) {
    const message = {
      id: `confirmation-${confirmation.reservationId}`,
      type: 'booking-confirmation',
      payload: confirmation,
    };
    await this.outbox.add(message);
    return true;
  }
}
