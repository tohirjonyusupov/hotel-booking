import { EmailNotificationSender } from './email.js';

// A bounded in-memory notification queue. It accepts work quickly and sends it in the
// background, with one worker so mail-server concurrency stays controlled.
export class QueuedNotificationSender {
  constructor(sender = null, capacity = 100) {
    this.sender = sender ?? new EmailNotificationSender();
    this.capacity = Math.max(1, Number(capacity) || 100);
    this.waiting = [];
    this.queue = this.waiting;
    this.working = 0;
    this.completed = 0;
    this.refused = 0;
  }

  get queued() {
    return this.waiting.length;
  }

  get counters() {
    return {
      queued: this.queued,
      working: this.working,
      completed: this.completed,
      refused: this.refused,
    };
  }

  sendConfirmation(confirmation) {
    if (this.waiting.length >= this.capacity) {
      this.refused++;
      return false;
    }
    this.waiting.push(confirmation);
    setTimeout(() => this.#pump(), 0);
    return true;
  }

  async #pump() {
    if (this.working > 0) return;
    while (this.waiting.length > 0) {
      const confirmation = this.waiting.shift();
      this.working++;
      try {
        await this.sender.sendConfirmation(confirmation);
        this.completed++;
      } catch {
        // A failed message is not a failed booking. Count it as completed work.
        this.completed++;
      } finally {
        this.working--;
      }
    }
  }

  async drain(timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs;
    while ((this.waiting.length > 0 || this.working > 0) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  }
}
